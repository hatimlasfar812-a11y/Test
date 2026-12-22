rules_version = '2';

service cloud.firestore {
  match /databases/{database}/documents {

    // =========================================
    // AUTH & USER HELPERS
    // =========================================

    function signedIn() {
      return request.auth != null;
    }

    function userPath(uid) {
      return /databases/$(database)/documents/users/$(uid);
    }

    function userExists(uid) {
      return exists(userPath(uid));
    }

    function userData(uid) {
      return get(userPath(uid)).data;
    }

    function isAdmin() {
      return signedIn()
        && userExists(request.auth.uid)
        && userData(request.auth.uid).role == "admin";
    }

    function isStaff() {
      return signedIn()
        && userExists(request.auth.uid)
        && userData(request.auth.uid).role == "staff";
    }

    function isDriver() {
      return signedIn()
        && userExists(request.auth.uid)
        && userData(request.auth.uid).role == "driver"
        && userData(request.auth.uid).driverDocId is string;
    }

    // =========================================
    // PARTNER HELPERS
    // =========================================

    function isPartner() {
      return signedIn()
        && userExists(request.auth.uid)
        && userData(request.auth.uid).role == "partner"
        && userData(request.auth.uid).restaurantId is string;
    }

    function myRestaurantId() {
      return userData(request.auth.uid).restaurantId;
    }

    function partnerRestaurantUpdate(restaurantId) {
      return isPartner()
        && myRestaurantId() == restaurantId
        && request.resource.data.diff(resource.data)
          .affectedKeys()
          .hasOnly([
            "isOpen",
            "tempClosedUntil",
            "emergencyClosed",
            "workingHours",
            "defaultPrepTime",
            "updatedAt"
          ]);
    }

    function partnerProductToggle(restaurantId) {
      return isPartner()
        && myRestaurantId() == restaurantId
        && request.resource.data.diff(resource.data)
          .affectedKeys()
          .hasOnly([
            "available",
            "updatedAt"
          ])
        && request.resource.data.available is bool;
    }

    function partnerOrderAction() {
      let resData = resource.data;
      let reqData = request.resource.data;
      let changed = reqData.diff(resData).affectedKeys();

      let isAuth = isPartner()
        && ("restaurantId" in resData)
        && resData.restaurantId == myRestaurantId();

      // Accept order
      let isAccept =
        resData.confirmationStatus == "pending"
        && reqData.confirmationStatus == "confirmed"
        && reqData.status == "confirmed"
        && reqData.confirmedByUid == request.auth.uid
        && reqData.preparationTime is number
        && reqData.preparationTime >= 1
        && reqData.preparationTime <= 240
        && changed.hasOnly([
          "confirmationStatus",
          "status",
          "confirmedAt",
          "confirmedByUid",
          "confirmedByName",
          "preparationTime",
          "estimatedReadyAt",
          "updatedAt"
        ]);

      // Reject order
      let isReject =
        resData.confirmationStatus == "pending"
        && reqData.confirmationStatus == "rejected"
        && reqData.status == "cancelled"
        && changed.hasOnly([
          "confirmationStatus",
          "status",
          "rejectedAt",
          "rejectionReason",
          "rejectionNotes",
          "updatedAt"
        ]);

      // Mark order ready
      let isReady =
        resData.confirmationStatus == "confirmed"
        && (reqData.status == "ready" || reqData.status == resData.status)
        && changed.hasOnly([
          "status",
          "readyAt",
          "foodReadyAt",
          "updatedAt"
        ]);

      // Dispatch Engine (إرسال العرض للسائق)
           let isDispatch =
        resData.confirmationStatus == "confirmed" &&
        reqData.status == "searching_driver" &&
        changed.hasOnly([
          "status",
          "offeredTo",
          "offeredAt",
          "offerExpiresAt",
          "lastOfferResult",
          "updatedAt"
        ]);

      // Notify admin about late driver
      let isAlert =
        ("driverId" in resData)
        && resData.driverId is string
        && reqData.restaurantAlert == "driver_late"
        && changed.hasOnly([
          "restaurantAlert",
          "restaurantAlertAt",
          "restaurantAlertBy",
          "updatedAt"
        ]);

      return isAuth
        && (isAccept || isReject || isReady || isDispatch || isAlert);
    }

    // =========================================
    // DRIVER HELPERS
    // =========================================

    function myDriverId() {
      return userData(request.auth.uid).driverDocId;
    }

    function driverPath(driverId) {
      return /databases/$(database)/documents/drivers/$(driverId);
    }

    function driverData(driverId) {
      return get(driverPath(driverId)).data;
    }

    function driverNotBlocked(driverId) {
      let data = driverData(driverId);
      let status = "adminStatus" in data ? data.adminStatus : "active";
      let until = "suspendedUntil" in data ? data.suspendedUntil : null;

      return status == "active"
        || status == "warned"
        || status == "pending_verification"
        || (
          status == "suspended_temp"
          && until is timestamp
          && until < request.time
        );
    }

    function myActiveDriver() {
      return isDriver()
        && exists(driverPath(myDriverId()))
        && driverNotBlocked(myDriverId());
    }

    function orderPath(orderId) {
      return /databases/$(database)/documents/orders/$(orderId);
    }

    function validLiveOffer() {
      return resource.data.offerExpiresAt is timestamp
        && request.time <= resource.data.offerExpiresAt;
    }

    function offerExpiredOrMissing() {
      return !("offerExpiresAt" in resource.data)
        || resource.data.offerExpiresAt == null
        || (
          resource.data.offerExpiresAt is timestamp
          && request.time > resource.data.offerExpiresAt
        );
    }

    // =========================================
    // ORDER PRICING
    // =========================================

    function validOrderPricing() {
      let data = request.resource.data;
      let orderType = "orderType" in data ? data.orderType : "food";
      let subtotal = "subtotal" in data ? data.subtotal : 0;
      let deliveryFee = "deliveryFee" in data ? data.deliveryFee : 0;
      let serviceFee = "serviceFee" in data ? data.serviceFee : 0;
      let discount = "discount" in data ? data.discount : 0;
      let total = "total" in data ? data.total : -1;

      let validNumbers =
        subtotal is number && subtotal >= 0 &&
        deliveryFee is number && deliveryFee >= 0 &&
        serviceFee is number && serviceFee >= 0 &&
        discount is number && discount >= 0 &&
        total is number && total >= 0;

      let validNormalOrder =
        orderType != "external" && validNumbers &&
        discount <= subtotal + deliveryFee + serviceFee &&
        total >= subtotal - discount;

      let validExternalOrder =
        orderType == "external" && total is number && total >= 0 &&
        (!("driverFee" in data) || (data.driverFee is number && data.driverFee >= 0));

      return validNormalOrder || validExternalOrder;
    }

    // =========================================
    // ORDER TYPE
    // =========================================

    function validOrderType() {
      let t = "orderType" in request.resource.data ? request.resource.data.orderType : "food";
      return t == "restaurant" || t == "food" || t == "store" || t == "grocery" || t == "pharmacy" || t == "package" || t == "external";
    }

    // =========================================
    // STAFF RESTAURANT CONFIRMATION
    // =========================================

    function staffRestaurantConfirmation() {
      let data = request.resource.data;
      let resData = resource.data;
      let currentConf = "restaurantConfirmation" in resData ? resData.restaurantConfirmation : "";
      let newConf = "restaurantConfirmation" in data ? data.restaurantConfirmation : "";
      let confBy = "confirmedByUid" in data ? data.confirmedByUid : "";
      let orderType = "orderType" in resData ? resData.orderType : "food";

      return isStaff()
        && orderType != "external"
        && currentConf == "pending"
        && (newConf == "confirmed" || newConf == "rejected")
        && confBy == request.auth.uid
        && data.diff(resData).affectedKeys().hasOnly([
          "restaurantConfirmation", "confirmedByUid", "confirmedByName", "confirmedAt", "rejectionReason", "updatedAt"
        ]);
    }

    // =========================================
    // USERS
    // =========================================

    match /users/{uid} {
      allow read: if signedIn() && (request.auth.uid == uid || isAdmin() || isStaff());
      allow create: if signedIn()
        && request.auth.uid == uid
        && (!("role" in request.resource.data) || request.resource.data.role == "customer")
        && !request.resource.data.keys().hasAny(["adminStatus", "driverDocId", "restaurantId", "points", "balance", "wallet", "totalSpent", "ordersCount"]);
      allow update: if isAdmin()
        || (signedIn() && request.auth.uid == uid && request.resource.data.diff(resource.data).affectedKeys().hasOnly([
          "name", "fullName", "phone", "avatar", "addresses", "defaultAddress", "selectedAddress", "latitude", "longitude", "fcmToken", "lastSeen", "language", "updatedAt"
        ]));
      allow delete: if isAdmin();
    }

    // =========================================
    // ORDERS
    // =========================================

    match /orders/{orderId} {
      allow read: if isAdmin()
        || isStaff()
        || (signedIn() && (resource.data.uid == request.auth.uid || resource.data.userId == request.auth.uid))
        || (isPartner() && ("restaurantId" in resource.data) && resource.data.restaurantId == myRestaurantId())
        || (isDriver() && (resource.data.offeredTo == myDriverId() || resource.data.driverId == myDriverId() || (exists(driverPath(myDriverId())) && driverData(myDriverId()).currentOrderId == orderId)));

            // إنشاء الطلبات: عبر الـ Worker (حساب الخدمة) أو الإدارة فقط
      allow create: if isAdmin() &&
        validOrderType() &&
        validOrderPricing();
      allow update: if isAdmin()
        || (signedIn() && (resource.data.uid == request.auth.uid || resource.data.userId == request.auth.uid)
          && request.resource.data.diff(resource.data).affectedKeys().hasOnly(["review", "rating", "reviewedAt", "updatedAt"])
          && resource.data.status in ["delivered", "completed"])
        || acceptedOffer(orderId)
        || rejectedOffer()
        || releasedExpiredOffer()
        || driverDeliveryProgress()
        || driverOrderLocationUpdate()
        || staffRestaurantConfirmation()
        || partnerOrderAction();

      allow delete: if isAdmin();

      // ✅ إضافة driverPhone للسماح للسائق بحفظ رقمه عند القبول
      function acceptedOffer(orderId) {
        return myActiveDriver()
          && resource.data.status == "searching_driver"
          && resource.data.offeredTo == myDriverId()
          && validLiveOffer()
          && request.resource.data.status == "assigned"
          && request.resource.data.driverId == myDriverId()
          && request.resource.data.offeredTo == null
          && request.resource.data.diff(resource.data).affectedKeys().hasOnly([
            "status", "driverId", "driverName", "driverPhone", "offeredTo", "assignedAt", "offerExpiresAt", "updatedAt"
          ])
          && getAfter(driverPath(myDriverId())).data.currentOrderId == orderId;
      }

      function rejectedOffer() {
        return myActiveDriver()
          && resource.data.status == "searching_driver"
          && resource.data.offeredTo == myDriverId()
          && validLiveOffer()
          && request.resource.data.diff(resource.data).affectedKeys().hasOnly([
            "rejectedBy", "lastRejectReason", "lastRejectNotes", "updatedAt"
          ])
          && request.resource.data.rejectedBy is list;
      }

      function releasedExpiredOffer() {
        return myActiveDriver()
          && resource.data.status == "searching_driver"
          && resource.data.offeredTo == myDriverId()
          && offerExpiredOrMissing()
          && request.resource.data.lastOfferResult == "expired"
          && request.resource.data.diff(resource.data).affectedKeys().hasOnly([
            "offeredTo", "offerExpiresAt", "lastOfferResult", "updatedAt"
          ])
          && request.resource.data.offeredTo == null;
      }

      function driverDeliveryProgress() {
        return myActiveDriver()
          && resource.data.driverId == myDriverId()
          && (
            (resource.data.status == "assigned" && request.resource.data.status == "picked_up")
            || (resource.data.status == "picked_up" && (request.resource.data.status == "on_the_way" || request.resource.data.status == "delivered"))
            || (resource.data.status == "on_the_way" && request.resource.data.status == "delivered")
          )
          && request.resource.data.diff(resource.data).affectedKeys().hasOnly([
            "status", "pickedUpAt", "onTheWayAt", "deliveredAt", "updatedAt"
          ]);
      }

      function driverOrderLocationUpdate() {
        return myActiveDriver()
          && resource.data.driverId == myDriverId()
          && request.resource.data.diff(resource.data).affectedKeys().hasOnly([
            "driverLocation", "driverLocationUpdatedAt", "updatedAt"
          ]);
      }
    }

    // =========================================
    // DRIVERS
    // =========================================

   match /drivers/{driverId} {
      allow read: if isAdmin()
        || isStaff()
        || isPartner()
        || (isDriver() && myDriverId() == driverId);

      allow create: if isAdmin();

      allow update: if isAdmin()
        || (isDriver()
          && myDriverId() == driverId
          && (
            // 1. التحديثات العادية (تشترط أن يكون الحساب غير موقوف)
            (driverNotBlocked(driverId)
              && request.resource.data.diff(resource.data).affectedKeys().hasOnly([
                "status", "lastHeartbeat", "location", "locationUpdatedAt", "currentOrderId", "currentRequestId", "updatedAt", "name", "phone", "image", "onBreak"
              ])
              && request.resource.data.status in ["online", "offline", "online_busy"]
              && (
                request.resource.data.currentOrderId == null
                || (request.resource.data.currentOrderId is string
                  && (request.resource.data.currentOrderId == resource.data.currentOrderId
                    || (exists(orderPath(request.resource.data.currentOrderId))
                      && getAfter(orderPath(request.resource.data.currentOrderId)).data.driverId == driverId)))
              )
            )
            ||
            // 2. السماح بإخفاء الإنذار (حتى لو كان الحساب موقوفاً)
            (request.resource.data.diff(resource.data).affectedKeys().hasOnly([
              "adminStatus", "adminNotes", "updatedAt"
            ]))
          ));

      allow delete: if isAdmin();

      match /warnings/{warningId} {
        allow read: if isAdmin() || (isDriver() && myDriverId() == driverId);
        allow create: if isAdmin()
          && request.resource.data.issuedBy == request.auth.uid;
        allow update, delete: if false;
      }
    }

    // =========================================
    // POINT TRANSACTIONS
    // =========================================

    match /pointTransactions/{transactionId} {
      allow read: if isAdmin() || (signedIn() && resource.data.userId == request.auth.uid);
      allow create: if isAdmin();
      allow update, delete: if isAdmin();
    }

    // =========================================
    // DRIVER EARNINGS & REVIEWS
    // =========================================

  _earnings/{earningId} {
      allow read: if isAdmin() || (isDriver() && resource.data.driverId == myDriverId());
      allow create, update, delete: if isAdmin();
    }

    match /driver_reviews/{reviewId} {
      allow read: if isAdmin() || (isDriver() && resource.data.driverId == myDriverId()) || (signedIn() && resource.data.userId == request.auth.uid);
      allow create: if signedIn() && request.resource.data.userId == request.auth.uid && request.resource.data.rating is number && request.resource.data.rating >= 1 && request.resource.data.rating <= 5;
      allow update, delete: if isAdmin();
    }

    // =========================================
    // DISPATCH LOGS
    // =========================================

    match /dispatch_logs/{logId} {
      allow read: if isAdmin() || isStaff();
      allow create, update, delete: if isAdmin();
    }

    // =========================================
    // RESTAURANTS & STORES
    // =========================================

    match /restaurants/{restaurantId} {
      allow read: if true;
      allow create, delete: if isAdmin();
      allow update: if isAdmin() || partnerRestaurantUpdate(restaurantId);

      match /menu/{productId} {
        allow read: if true;
        allow create, delete: if isAdmin();
        allow update: if isAdmin() || partnerProductToggle(restaurantId);
      }

      match /categories/{categoryId} {
        allow read: if true;
        allow create, update, delete: if isAdmin();
      }
    }

    match /foodCategories/{categoryId} {
      allow read: if true;
      allow create, update, delete: if isAdmin();
    }

    match /stores/{storeId} {
      allow read: if true;
      allow create, update, delete: if isAdmin();
      match /products/{productId} {
        allow read: if true;
        allow create, update, delete: if isAdmin();
      }
    }

    match /hypermarkets/{hypermarketId} {
      allow read: if true;
      allow create, update, delete: if isAdmin();
    }

    match /hypermarket_products/{productId} {
      allow read: if true;
      allow create, update, delete: if isAdmin();
    }

    match /shops/{shopId} {
      allow read: if true;
      allow create, update, delete: if isAdmin();
      match /products/{productId} {
        allow read: if true;
        allow create, update, delete: if isAdmin();
      }
    }

    match /groceries/{groceryId} {
      allow read: if true;
      allow create, update, delete: if isAdmin();
      match /products/{productId} {
        allow read: if true;
        allow create, update, delete: if isAdmin();
      }
    }

    match /paraBeauty/{storeId} {
      allow read: if true;
      allow create, update, delete: if isAdmin();
      match /products/{productId} {
        allow read: if true;
        allow create, update, delete: if isAdmin();
      }
    }

    // =========================================
    // BANNERS, OFFERS, COUPONS, SETTINGS, ZONES
    // =========================================

    match /banners/{bannerId} {
      allow read: if true;
      allow create, update, delete: if isAdmin();
    }

    match /offers/{offerId} {
      allow read: if true;
      allow create, update, delete: if isAdmin();
    }

    match /coupons/{couponId} {
      allow read: if true;
      allow create, update, delete: if isAdmin();
    }

    match /settings/{settingId} {
      allow read: if true;
      allow create, update, delete: if isAdmin();
    }

    match /zones/{zoneId} {
      allow read: if true;
      allow create, update, delete: if isAdmin();
    }

    // =========================================
    // ADMIN NOTIFICATIONS (تأخر السائق)
    // الإدارة فقط. لا السائق ولا الشريك ولا العميل يقرؤون أو يكتبون هنا:
    // الكود الحالي ينشئ الإشعار من تطبيق الإدارة، والشريك ينبّه عبر
    // orders.restaurantAlert (مسموح في partnerOrderAction) وليس عبر هذه المجموعة.
    // =========================================

    match /admin_notifications/{notifId} {
      allow read: if isAdmin();

      allow create: if isAdmin()
        && request.resource.data.type is string
        && request.resource.data.status is string;

      // فقط حقول الحالة/القراءة/الإنذار؛ بيانات التأخير نفسها (سائق، طلب، مطعم، أوقات) غير قابلة للتعديل
      allow update: if isAdmin()
        && request.resource.data.diff(resource.data).affectedKeys().hasOnly([
          "status", "resolvedAt", "pickedUpAtMs",
          "readBy",
          "warningIssued", "warningId", "warningReason",
          "warningBy", "warningByName", "warningAt"
        ]);

      allow delete: if false;
    }

    // =========================================
    // LOGS & AUDIT
    // =========================================

    match /sync_logs/{logId} {
      allow read, write: if isAdmin();
    }

    match /admin_audit/{logId} {
      allow read, create: if isAdmin();
      allow update, delete: if false;
    }
    
        // =========================================
    // RESTAURANT-REQUESTED DRIVERS (طلب سائق من المطعم)
    // =========================================

    function requestPath(requestId) {
      return /databases/$(database)/documents/driver_requests/$(requestId);
    }

    function requestOfferPath(requestId, driverId) {
      return /databases/$(database)/documents/driver_request_offers/$(requestId + "_" + driverId);
    }

    match /driver_requests/{requestId} {
      allow read: if isAdmin() || isStaff()
        || (isPartner() && resource.data.restaurantId == myRestaurantId())
        || (isDriver() && exists(requestOfferPath(requestId, myDriverId())));

      allow create: if isPartner()
        && request.resource.data.restaurantId == myRestaurantId()
        && request.resource.data.source == "restaurant_phone"
        && request.resource.data.status in ["pending", "offered"]
        && request.resource.data.customerPhone is string
        && request.resource.data.requestedCount is int
        && request.resource.data.requestedCount >= 1
        && request.resource.data.requestedCount <= 10
        && request.resource.data.acceptedCount == 0
        && request.resource.data.acceptedDriverIds.size() == 0;

      allow update: if isAdmin()
        || partnerRequestAction()
        || driverRequestAccept(requestId);

      allow delete: if isAdmin();

      function partnerRequestAction() {
        let r = resource.data;
        let d = request.resource.data;
        let changed = d.diff(r).affectedKeys();
        return isPartner()
          && r.restaurantId == myRestaurantId()
          && (
            // إلغاء
            (r.status in ["pending", "offered", "partially_accepted", "accepted"]
              && d.status == "cancelled"
              && changed.hasOnly(["status", "cancelledAt", "cancelledBy", "cancelReason", "updatedAt"]))
            // أول عروض بعد البحث
            || (r.status == "pending" && d.status == "offered"
              && changed.hasOnly(["status", "lastSearchAt", "updatedAt"]))
            // اكتملت المهمة
            || (r.status == "accepted" && d.status == "completed"
              && changed.hasOnly(["status", "completedAt", "updatedAt"]))
          );
      }

      function driverRequestAccept(requestId) {
        let r = resource.data;
        let d = request.resource.data;
        return isDriver()
          && myActiveDriver()
          && exists(requestOfferPath(requestId, myDriverId()))
          && get(requestOfferPath(requestId, myDriverId())).data.status == "offered"
          && getAfter(requestOfferPath(requestId, myDriverId())).data.status == "accepted"
          && r.status in ["offered", "partially_accepted"]
          && d.diff(r).affectedKeys().hasOnly(["status", "acceptedCount", "acceptedDriverIds", "updatedAt"])
          && d.acceptedCount == r.acceptedCount + 1
          && d.acceptedCount <= r.requestedCount
          && d.acceptedDriverIds.size() == r.acceptedDriverIds.size() + 1
          && myDriverId() in d.acceptedDriverIds
          && d.status == (d.acceptedCount == r.requestedCount ? "accepted" : "partially_accepted");
      }
    }

    match /driver_request_offers/{offerId} {
      allow read: if isAdmin() || isStaff()
        || (isDriver() && resource.data.driverId == myDriverId())
        || (isPartner() && resource.data.restaurantId == myRestaurantId());

      allow create: if isPartner()
        && request.resource.data.restaurantId == myRestaurantId()
        && request.resource.data.source == "restaurant_phone"
        && request.resource.data.status == "offered"
        && offerId == request.resource.data.requestId + "_" + request.resource.data.driverId
        && getAfter(requestPath(request.resource.data.requestId)).data.restaurantId == myRestaurantId();

      allow update: if isAdmin() || driverOfferResponse() || partnerOfferAction();
      allow delete: if isAdmin();

      function driverOfferResponse() {
        let r = resource.data;
        let d = request.resource.data;
        let changed = d.diff(r).affectedKeys();
        return isDriver()
          && r.driverId == myDriverId()
          && driverNotBlocked(myDriverId())
          && (
            // قبول (يجب أن تُحدَّث وثيقة السائق في نفس المعاملة)
            (r.status == "offered" && request.time <= r.expiresAt && d.status == "accepted"
              && changed.hasOnly(["status", "acceptedAt", "updatedAt"])
              && getAfter(driverPath(myDriverId())).data.currentRequestId == r.requestId)
            // رفض
            || (r.status == "offered" && d.status == "rejected"
              && changed.hasOnly(["status", "rejectedAt", "updatedAt"]))
            // انتهاء المهلة
            || (r.status == "offered" && request.time > r.expiresAt && d.status == "expired"
              && changed.hasOnly(["status", "updatedAt"]))
            // إنهاء المهمة
            || (r.status == "accepted" && d.status == "completed"
              && changed.hasOnly(["status", "completedAt", "updatedAt"]))
          );
      }

      function partnerOfferAction() {
        let r = resource.data;
        let d = request.resource.data;
        let changed = d.diff(r).affectedKeys();
        return isPartner()
          && r.restaurantId == myRestaurantId()
          && (
            (r.status == "offered" && request.time > r.expiresAt && d.status == "expired"
              && changed.hasOnly(["status", "updatedAt"]))
            || (r.status in ["offered", "accepted"] && d.status == "cancelled"
              && changed.hasOnly(["status", "cancelledAt", "updatedAt"]))
          );
      }
    }

    // =========================================
    // DEFAULT DENY
    // =========================================

    match /{document=**} {
      allow read, write: if false;
    }
  }
}