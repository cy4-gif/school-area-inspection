/* =========================================
   SCHOOL AREA INSPECTION SYSTEM
   BACKEND - GOOGLE APPS SCRIPT
   ใช้ฐานข้อมูลเดิม ห้ามสร้างใหม่ทับข้อมูล
========================================= */

const CONFIG = {
  SPREADSHEET_PROPERTY: "SPREADSHEET_ID",
  PHOTO_FOLDER_PROPERTY: "PHOTO_FOLDER_ID",
  SESSION_SECONDS: 21600,
  MAX_PHOTO_BYTES: 5 * 1024 * 1024,

  // Cache บัญชีผู้ดูแล 60 วินาที
  ADMIN_CACHE_SECONDS: 60
};

/* ---------- เปิดหน้าเว็บไซต์และ API GET ---------- */

function doGet(e) {
  const action = e && e.parameter ? e.parameter.action : "";

  if (action === "publicData") {
    return jsonResponse_(apiGetPublicData());
  }

  if (action === "photo") {
    return jsonResponse_(
      apiGetPublicPhoto({
        fileId: e.parameter.fileId
      })
    );
  }

  return HtmlService.createHtmlOutputFromFile("Index")
    .setTitle("ระบบตรวจเขตพื้นที่โรงเรียน")
    .addMetaTag("viewport", "width=device-width, initial-scale=1");
}

/* ---------- ส่ง JSON ---------- */

function jsonResponse_(data) {
  return ContentService
    .createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}

/* ---------- เชื่อมต่อฐานข้อมูลเดิม ---------- */

function getDatabase_() {
  const id = PropertiesService.getScriptProperties()
    .getProperty(CONFIG.SPREADSHEET_PROPERTY);

  if (!id) throw new Error("ไม่พบ SPREADSHEET_ID");

  return SpreadsheetApp.openById(id);
}

function getSheet_(name) {
  const sheet = getDatabase_().getSheetByName(name);
  if (!sheet) throw new Error("ไม่พบชีต " + name);
  return sheet;
}

/* ---------- ตรวจสอบผู้ดูแล ---------- */

function validateAdminSession_(token) {
  if (!token) return false;

  return Boolean(
    CacheService.getScriptCache()
      .get("admin_session_" + token)
  );
}

/* ---------- สร้าง Cache Key สำหรับบัญชี ---------- */

function getAdminCacheKey_(username) {
  const digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    String(username),
    Utilities.Charset.UTF_8
  );

  const key = digest.map(function(byte) {
    const value = (byte + 256) % 256;
    return value.toString(16).padStart(2, "0");
  }).join("");

  return "admin_account_" + key;
}

/* ---------- อ่านบัญชีผู้ดูแลจาก Cache ---------- */

function getAdminAccount_(username) {
  const cache = CacheService.getScriptCache();
  const cacheKey = getAdminCacheKey_(username);

  // ลองอ่านจาก Cache ก่อน
  const cached = cache.get(cacheKey);

  if (cached) {
    try {
      const account = JSON.parse(cached);

      if (
        account &&
        account.username === username &&
        account.status === "ใช้งาน"
      ) {
        return account;
      }
    } catch (error) {
      cache.remove(cacheKey);
    }
  }

  // หากไม่มี Cache จึงอ่านจาก Google Sheets
  const sheet = getSheet_("Admin");
  const lastRow = sheet.getLastRow();

  const rows = lastRow > 1
    ? sheet.getRange(2, 1, lastRow - 1, 4).getValues()
    : [];

  const row = rows.find(item =>
    String(item[0]) === username &&
    String(item[3]) === "ใช้งาน"
  );

  if (!row) {
    return null;
  }

  const account = {
    username: String(row[0]),
    passwordData: String(row[1]),
    inspector: String(row[2] || ""),
    status: String(row[3])
  };

  cache.put(
    cacheKey,
    JSON.stringify(account),
    CONFIG.ADMIN_CACHE_SECONDS
  );

  return account;
}

/* ---------- ล้าง Cache บัญชีผู้ดูแล ---------- */

function clearAdminAccountCache(username) {
  username = String(username || "").trim();

  if (!username) {
    throw new Error("กรุณาระบุชื่อผู้ใช้");
  }

  CacheService.getScriptCache()
    .remove(getAdminCacheKey_(username));

  return {
    success: true,
    message: "ล้าง Cache บัญชีผู้ดูแลแล้ว"
  };
}

/* ---------- เข้าสู่ระบบ ---------- */

function apiLogin(username, password) {
  const startTime = Date.now();
  let readTime = 0;
  let hashTime = 0;

  try {
    username = String(username || "").trim();
    password = String(password || "");

    if (!username || !password) {
      return {
        success: false,
        message: "กรุณากรอกชื่อผู้ใช้และรหัสผ่าน"
      };
    }

    const cache = CacheService.getScriptCache();
    const attemptKey = "login_attempt_" + username;
    const attempts = Number(cache.get(attemptKey) || 0);

    if (attempts >= 5) {
      return {
        success: false,
        message: "เข้าสู่ระบบผิดหลายครั้ง กรุณารอสักครู่"
      };
    }

    // อ่านข้อมูลบัญชี โดยใช้ Cache ก่อน
    const readStart = Date.now();
    const account = getAdminAccount_(username);
    readTime = Date.now() - readStart;

    if (!account) {
      cache.put(attemptKey, String(attempts + 1), 900);

      return {
        success: false,
        message: "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง"
      };
    }

    const stored = account.passwordData.split("$");

    if (stored.length !== 2) {
      throw new Error("รูปแบบรหัสผ่านในชีต Admin ไม่ถูกต้อง");
    }

    // คงวิธีตรวจสอบรหัสผ่านเดิม 20,000 รอบ
    const hashStart = Date.now();

    let hash = stored[0] + ":" + password;

    for (let i = 0; i < 20000; i++) {
      hash = Utilities.base64Encode(
        Utilities.computeDigest(
          Utilities.DigestAlgorithm.SHA_256,
          hash,
          Utilities.Charset.UTF_8
        )
      );
    }

    hashTime = Date.now() - hashStart;

    if (hash !== stored[1]) {
      cache.put(attemptKey, String(attempts + 1), 900);

      return {
        success: false,
        message: "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง"
      };
    }

    cache.remove(attemptKey);

    const token = Utilities.getUuid() + Utilities.getUuid();

    cache.put(
      "admin_session_" + token,
      username,
      CONFIG.SESSION_SECONDS
    );

    const totalTime = Date.now() - startTime;

    console.log(
      "LOGIN PERFORMANCE | " +
      "Read account: " + readTime + " ms | " +
      "Password hash: " + hashTime + " ms | " +
      "Total: " + totalTime + " ms"
    );

    return {
      success: true,
      token: token,
      expiresIn: CONFIG.SESSION_SECONDS,
      inspector: account.inspector
    };

  } catch (error) {
    console.error(error);

    console.log(
      "LOGIN ERROR | Total: " +
      (Date.now() - startTime) + " ms"
    );

    return {
      success: false,
      message: error.message
    };
  }
}

function apiLogout(token) {
  if (token) {
    CacheService.getScriptCache()
      .remove("admin_session_" + token);
  }

  return { success: true };
}

/* ---------- อ่านข้อมูลสาธารณะ ---------- */

function apiGetPublicData() {
  try {
    const areaSheet = getSheet_("Areas");
    const inspectionSheet = getSheet_("Inspections");

    const areaRows = areaSheet.getLastRow() > 1
      ? areaSheet.getRange(
          2, 1, areaSheet.getLastRow() - 1, 3
        ).getValues()
      : [];

    const inspectionRows = inspectionSheet.getLastRow() > 1
      ? inspectionSheet.getRange(
          2, 1, inspectionSheet.getLastRow() - 1, 8
        ).getValues()
      : [];

    const history = inspectionRows.map(row => ({
      id: String(row[0] || ""),
      date: normalizeDate_(row[1]),
      time: normalizeTime_(row[2]),
      area: String(row[3] || ""),
      status: String(row[4] || ""),
      details: String(row[5] || ""),
      photoFileId: String(row[6] || ""),
      hasPhoto: Boolean(row[6]),
      photoAvailable: Boolean(row[6]),
      inspector: String(row[7] || "")
    }));

    history.sort((a, b) =>
      (b.date + " " + b.time).localeCompare(
        a.date + " " + a.time
      )
    );

    const areas = areaRows.map(row => {
      const name = String(row[1] || "");
      const latest = history.find(item => item.area === name);

      return {
        id: String(row[0] || ""),
        name: name,
        status: latest ? latest.status : "ยังไม่ได้ตรวจ",
        lastInspection: latest || null
      };
    });

    return {
      success: true,
      areas: areas,
      history: history
    };

  } catch (error) {
    console.error(error);

    return {
      success: false,
      message: error.message
    };
  }
}

function normalizeDate_(value) {
  if (value instanceof Date) {
    return Utilities.formatDate(
      value,
      Session.getScriptTimeZone(),
      "yyyy-MM-dd"
    );
  }

  return String(value || "");
}

function normalizeTime_(value) {
  if (value instanceof Date) {
    return Utilities.formatDate(
      value,
      Session.getScriptTimeZone(),
      "HH:mm:ss"
    );
  }

  return String(value || "");
}

/* ---------- ตรวจสอบว่าไฟล์ภาพอยู่ในโฟลเดอร์ที่กำหนด ---------- */

function getVerifiedPhotoFile_(fileId) {
  fileId = String(fileId || "").trim();

  if (!fileId) {
    throw new Error("ไม่พบรหัสภาพ");
  }

  const folderId = PropertiesService.getScriptProperties()
    .getProperty(CONFIG.PHOTO_FOLDER_PROPERTY);

  if (!folderId) {
    throw new Error("ไม่พบ PHOTO_FOLDER_ID");
  }

  const folder = DriveApp.getFolderById(folderId);
  const file = DriveApp.getFileById(fileId);

  if (file.isTrashed()) {
    throw new Error("ไม่พบไฟล์ภาพ");
  }

  const parents = file.getParents();
  let validParent = false;

  while (parents.hasNext()) {
    if (parents.next().getId() === folder.getId()) {
      validParent = true;
    }
  }

  if (!validParent) {
    throw new Error("ไม่อนุญาตให้ดูภาพนี้");
  }

  const blob = file.getBlob();
  const mime = blob.getContentType();

  if (!["image/jpeg", "image/png", "image/webp"].includes(mime)) {
    throw new Error("ชนิดไฟล์ไม่รองรับ");
  }

  const bytes = blob.getBytes();

  if (bytes.length > CONFIG.MAX_PHOTO_BYTES) {
    throw new Error("ภาพมีขนาดใหญ่เกินไป");
  }

  return {
    mimeType: mime,
    data: Utilities.base64Encode(bytes)
  };
}

/* ---------- ดูภาพสาธารณะที่แนบกับประวัติจริง ---------- */

function apiGetPublicPhoto(data) {
  try {
    const fileId = String(data && data.fileId || "").trim();

    if (!fileId) {
      throw new Error("ไม่พบรหัสภาพ");
    }

    const sheet = getSheet_("Inspections");
    const lastRow = sheet.getLastRow();

    if (lastRow < 2) {
      throw new Error("ไม่พบประวัติการตรวจ");
    }

    const rows = sheet.getRange(
      2, 1, lastRow - 1, 8
    ).getValues();

    const exists = rows.some(row =>
      String(row[6] || "").trim() === fileId
    );

    if (!exists) {
      throw new Error("ไม่พบภาพในประวัติการตรวจ");
    }

    const photo = getVerifiedPhotoFile_(fileId);

    return {
      success: true,
      mimeType: photo.mimeType,
      data: photo.data
    };

  } catch (error) {
    console.error(error);

    return {
      success: false,
      message: error.message
    };
  }
}

/* ---------- เพิ่มจุดตรวจ ---------- */

function apiAddArea(data) {
  const lock = LockService.getScriptLock();

  try {
    if (!data || !validateAdminSession_(data.token)) {
      throw new Error("กรุณาเข้าสู่ระบบใหม่");
    }

    const name = String(data.name || "").trim();

    if (!name) throw new Error("กรุณากรอกชื่อจุดตรวจ");
    if (name.length > 100) throw new Error("ชื่อจุดตรวจยาวเกินไป");

    lock.waitLock(10000);

    try {
      const sheet = getSheet_("Areas");

      const rows = sheet.getLastRow() > 1
        ? sheet.getRange(
            2, 1, sheet.getLastRow() - 1, 3
          ).getValues()
        : [];

      if (rows.some(row =>
        String(row[1] || "").trim().toLowerCase() ===
        name.toLowerCase()
      )) {
        throw new Error("มีจุดตรวจชื่อนี้อยู่แล้ว");
      }

      const ids = rows.map(row => Number(row[0]))
        .filter(n => Number.isFinite(n) && n > 0);

      const newId = ids.length
        ? Math.max(...ids) + 1
        : 1;

      sheet.appendRow([
        newId,
        name,
        "ยังไม่ได้ตรวจ"
      ]);

      return {
        success: true,
        message: "เพิ่มจุดตรวจสำเร็จ"
      };

    } finally {
      lock.releaseLock();
    }

  } catch (error) {
    return {
      success: false,
      message: error.message
    };
  }
}

/* ---------- แก้ไขจุดตรวจ ---------- */

function apiUpdateArea(data) {
  const lock = LockService.getScriptLock();

  try {
    if (!data || !validateAdminSession_(data.token)) {
      throw new Error("กรุณาเข้าสู่ระบบใหม่");
    }

    const areaId = String(data.id || "").trim();
    const name = String(data.name || "").trim();

    if (!areaId) throw new Error("ไม่พบรหัสจุดตรวจ");
    if (!name) throw new Error("กรุณากรอกชื่อจุดตรวจ");
    if (name.length > 100) throw new Error("ชื่อจุดตรวจยาวเกินไป");

    lock.waitLock(10000);

    try {
      const sheet = getSheet_("Areas");
      const lastRow = sheet.getLastRow();

      if (lastRow < 2) throw new Error("ไม่พบจุดตรวจ");

      const rows = sheet.getRange(
        2, 1, lastRow - 1, 3
      ).getValues();

      const index = rows.findIndex(row =>
        String(row[0]) === areaId
      );

      if (index === -1) throw new Error("ไม่พบจุดตรวจนี้");

      const duplicate = rows.some((row, i) =>
        i !== index &&
        String(row[1] || "").trim().toLowerCase() === name.toLowerCase()
      );

      if (duplicate) throw new Error("มีจุดตรวจชื่อนี้อยู่แล้ว");

      sheet.getRange(index + 2, 2).setValue(name);

      return {
        success: true,
        message: "แก้ไขชื่อจุดตรวจสำเร็จ"
      };

    } finally {
      lock.releaseLock();
    }

  } catch (error) {
    return {
      success: false,
      message: error.message
    };
  }
}

/* ---------- ลบจุดตรวจ ---------- */

function apiDeleteArea(data) {
  const lock = LockService.getScriptLock();

  try {
    if (!data || !validateAdminSession_(data.token)) {
      throw new Error("กรุณาเข้าสู่ระบบใหม่");
    }

    const areaId = String(data.id || "").trim();

    if (!areaId) throw new Error("ไม่พบรหัสจุดตรวจ");

    lock.waitLock(10000);

    try {
      const sheet = getSheet_("Areas");
      const lastRow = sheet.getLastRow();

      if (lastRow < 2) throw new Error("ไม่พบจุดตรวจ");

      const rows = sheet.getRange(
        2, 1, lastRow - 1, 3
      ).getValues();

      const index = rows.findIndex(row =>
        String(row[0]) === areaId
      );

      if (index === -1) throw new Error("ไม่พบจุดตรวจนี้");

      // ลบเฉพาะแถวใน Areas
      // ไม่ลบประวัติใน Inspections
      sheet.deleteRow(index + 2);

      return {
        success: true,
        message: "ลบจุดตรวจสำเร็จ"
      };

    } finally {
      lock.releaseLock();
    }

  } catch (error) {
    return {
      success: false,
      message: error.message
    };
  }
}

/* ---------- อัปโหลดภาพหลักฐาน ---------- */

function apiUploadPhoto(data) {
  try {
    if (!data || !validateAdminSession_(data.token)) {
      throw new Error("กรุณาเข้าสู่ระบบใหม่");
    }

    const match = String(data.image || "").match(
      /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/
    );

    if (!match) {
      throw new Error("ชนิดไฟล์ภาพไม่รองรับ");
    }

    const bytes = Utilities.base64Decode(match[2]);

    if (bytes.length > CONFIG.MAX_PHOTO_BYTES) {
      throw new Error("รูปภาพต้องมีขนาดไม่เกิน 5 MB");
    }

    const folderId = PropertiesService.getScriptProperties()
      .getProperty(CONFIG.PHOTO_FOLDER_PROPERTY);

    if (!folderId) {
      throw new Error("ไม่พบ PHOTO_FOLDER_ID");
    }

    const folder = DriveApp.getFolderById(folderId);

    const name = String(data.fileName || "inspection.jpg")
      .replace(/[\\/:*?"<>|]/g, "_")
      .substring(0, 100);

    const blob = Utilities.newBlob(bytes, match[1], name);
    const file = folder.createFile(blob);

    // ไม่เปลี่ยนสิทธิ์ไฟล์เป็นสาธารณะ
    return {
      success: true,
      fileId: file.getId()
    };

  } catch (error) {
    return {
      success: false,
      message: error.message
    };
  }
}

/* ---------- บันทึกผลตรวจ ---------- */

function apiSaveInspection(data) {
  const lock = LockService.getScriptLock();

  try {
    if (!data || !validateAdminSession_(data.token)) {
      throw new Error("กรุณาเข้าสู่ระบบใหม่");
    }

    const area = String(data.area || "").trim();
    const status = String(data.status || "").trim();
    const details = String(data.details || "").trim();
    const inspector = String(data.inspector || "").trim();
    const photoId = String(data.photoFileId || "").trim();

    const allowed = [
      "ผ่าน",
      "ไม่ผ่าน",
      "ยังไม่ได้ตรวจ",
      "รอแก้ไข"
    ];

    if (!area || !status || !inspector) {
      throw new Error("กรุณากรอกข้อมูลให้ครบ");
    }

    if (!allowed.includes(status)) {
      throw new Error("สถานะไม่ถูกต้อง");
    }

    if (status === "ไม่ผ่าน" && !details) {
      throw new Error("กรุณาระบุรายละเอียดปัญหา");
    }

    if (status === "ไม่ผ่าน" && !photoId) {
      throw new Error("กรุณาแนบภาพหลักฐาน");
    }

    lock.waitLock(10000);

    try {
      const areaSheet = getSheet_("Areas");

      const areaRows = areaSheet.getLastRow() > 1
        ? areaSheet.getRange(
            2, 2, areaSheet.getLastRow() - 1, 1
          ).getValues().flat().map(String)
        : [];

      if (!areaRows.includes(area)) {
        throw new Error("ไม่พบจุดตรวจในฐานข้อมูล");
      }

      if (photoId) {
        getVerifiedPhotoFile_(photoId);
      }

      const now = new Date();
      const tz = Session.getScriptTimeZone();

      getSheet_("Inspections").appendRow([
        Utilities.getUuid(),
        Utilities.formatDate(now, tz, "yyyy-MM-dd"),
        Utilities.formatDate(now, tz, "HH:mm:ss"),
        area,
        status,
        details,
        photoId,
        inspector
      ]);

      return {
        success: true,
        message: "บันทึกผลตรวจสำเร็จ"
      };

    } finally {
      lock.releaseLock();
    }

  } catch (error) {
    return {
      success: false,
      message: error.message
    };
  }
}

/* ---------- ดูภาพหลักฐานสำหรับ Admin ---------- */

function apiGetPhoto(data) {
  try {
    if (!data || !validateAdminSession_(data.token)) {
      throw new Error("กรุณาเข้าสู่ระบบผู้ดูแลเพื่อดูภาพ");
    }

    const photo = getVerifiedPhotoFile_(data.fileId);

    return {
      success: true,
      mimeType: photo.mimeType,
      data: photo.data
    };

  } catch (error) {
    return {
      success: false,
      message: error.message
    };
  }
}

/* ---------- ดูภาพจากรหัสรายการตรวจ ---------- */

function apiGetInspectionPhoto(data) {
  try {
    const inspectionId = String(
      data && data.inspectionId || ""
    ).trim();

    if (!inspectionId) {
      throw new Error("ไม่พบรหัสรายการตรวจ");
    }

    const sheet = getSheet_("Inspections");
    const lastRow = sheet.getLastRow();

    if (lastRow < 2) {
      throw new Error("ยังไม่มีรายการตรวจ");
    }

    const rows = sheet.getRange(
      2, 1, lastRow - 1, 8
    ).getValues();

    const row = rows.find(item =>
      String(item[0] || "") === inspectionId
    );

    if (!row) {
      throw new Error("ไม่พบรายการตรวจนี้");
    }

    const photo = getVerifiedPhotoFile_(row[6]);

    return {
      success: true,
      mimeType: photo.mimeType,
      data: photo.data
    };

  } catch (error) {
    return {
      success: false,
      message: error.message
    };
  }
}

/* ---------- รับคำขอ POST จาก GitHub Pages ---------- */

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      throw new Error("ไม่พบข้อมูลที่ส่งเข้ามา");
    }

    const request = JSON.parse(e.postData.contents);

    let result;

    /*
      รองรับรูปแบบใหม่จาก app.js:
      { action: "login", username: "...", password: "..." }
    */

    if (request.action) {
      switch (request.action) {

        case "login":
          result = apiLogin(
            request.username,
            request.password
          );
          break;

        case "logout":
          result = apiLogout(request.token);
          break;

        case "uploadPhoto":
          result = apiUploadPhoto(request);
          break;

        case "saveInspection":
          result = apiSaveInspection(request);
          break;

        case "addArea":
          result = apiAddArea(request);
          break;

        case "updateArea":
          result = apiUpdateArea(request);
          break;

        case "deleteArea":
          result = apiDeleteArea(request);
          break;

        case "getPhoto":
          result = apiGetPhoto(request);
          break;

        case "getInspectionPhoto":
          result = apiGetInspectionPhoto(request);
          break;

        default:
          result = {
            success: false,
            message: "ไม่รู้จักคำสั่ง API: " + request.action
          };
      }

    /*
      รองรับรูปแบบเดิมจาก server.js:
      { name: "apiLogin", args: [...] }
    */

    } else if (request.name) {
      const args = Array.isArray(request.args)
        ? request.args
        : [];

      switch (request.name) {

        case "apiGetPublicData":
          result = apiGetPublicData();
          break;

        case "apiLogin":
          result = apiLogin(args[0], args[1]);
          break;

        case "apiLogout":
          result = apiLogout(args[0]);
          break;

        case "apiUploadPhoto":
          result = apiUploadPhoto(args[0]);
          break;

        case "apiSaveInspection":
          result = apiSaveInspection(args[0]);
          break;

        case "apiAddArea":
          result = apiAddArea(args[0]);
          break;

        case "apiUpdateArea":
          result = apiUpdateArea(args[0]);
          break;

        case "apiDeleteArea":
          result = apiDeleteArea(args[0]);
          break;

        case "apiGetPhoto":
          result = apiGetPhoto(args[0]);
          break;

        case "apiGetInspectionPhoto":
          result = apiGetInspectionPhoto(args[0]);
          break;

        default:
          result = {
            success: false,
            message: "ไม่รู้จักคำสั่ง API นี้"
          };
      }

    } else {
      throw new Error("ไม่พบคำสั่ง API");
    }

    return jsonResponse_(result);

  } catch (error) {
    console.error(error);

    return jsonResponse_({
      success: false,
      message: error.message || "เกิดข้อผิดพลาดในระบบ"
    });
  }
}
