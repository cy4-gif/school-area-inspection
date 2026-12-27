
/* =========================================
   SCHOOL AREA INSPECTION SYSTEM
   BACKEND - GOOGLE APPS SCRIPT
   ใช้ฐานข้อมูลเดิม ห้ามสร้างใหม่ทับข้อมูล
========================================= */

const CONFIG = {
  SPREADSHEET_PROPERTY: "SPREADSHEET_ID",
  PHOTO_FOLDER_PROPERTY: "PHOTO_FOLDER_ID",
  SESSION_SECONDS: 21600,
  MAX_PHOTO_BYTES: 5 * 1024 * 1024
};

/* ---------- เปิดหน้าเว็บไซต์ ---------- */

function doGet() {
  return HtmlService.createHtmlOutputFromFile("Index")
    .setTitle("ระบบตรวจเขตพื้นที่โรงเรียน")
    .addMetaTag("viewport", "width=device-width, initial-scale=1");
}

/* ---------- เชื่อมต่อฐานข้อมูล ---------- */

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

function apiLogin(username, password) {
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

    const sheet = getSheet_("Admin");
    const rows = sheet.getLastRow() > 1
      ? sheet.getRange(2, 1, sheet.getLastRow() - 1, 4).getValues()
      : [];

    const account = rows.find(row =>
      String(row[0]) === username &&
      String(row[3]) === "ใช้งาน"
    );

    if (!account) {
      cache.put(attemptKey, String(attempts + 1), 900);
      return {
        success: false,
        message: "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง"
      };
    }

    const stored = String(account[1]).split("$");

    if (stored.length !== 2) {
      throw new Error("รูปแบบรหัสผ่านในชีต Admin ไม่ถูกต้อง");
    }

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

    return {
      success: true,
      token: token,
      expiresIn: CONFIG.SESSION_SECONDS,
      inspector: String(account[2] || "")
    };

  } catch (error) {
    console.error(error);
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

/* ---------- อ่านข้อมูลสำหรับหน้าเว็บ ---------- */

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
      hasPhoto: Boolean(row[6]),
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

      const rows = sheet.getRange(2, 1, lastRow - 1, 3).getValues();

      const index = rows.findIndex(row =>
        String(row[0]) === areaId
      );

      if (index === -1) throw new Error("ไม่พบจุดตรวจนี้");

      const duplicate = rows.some((row, i) =>
        i !== index &&
        String(row[1] || "").trim().toLowerCase() === name.toLowerCase()
      );

      if (duplicate) throw new Error("มีจุดตรวจชื่อนี้อยู่แล้ว");

      // เปลี่ยนเฉพาะชื่อ คง ID และสถานะเดิม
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

      const rows = sheet.getRange(2, 1, lastRow - 1, 3).getValues();

      const index = rows.findIndex(row =>
        String(row[0]) === areaId
      );

      if (index === -1) throw new Error("ไม่พบจุดตรวจนี้");

      // ลบเฉพาะแถวใน Areas
      // ไม่ลบข้อมูลประวัติใน Inspections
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

    // ไฟล์ยังคงเป็นไฟล์ส่วนตัวใน Google Drive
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
        const folderId = PropertiesService.getScriptProperties()
          .getProperty(CONFIG.PHOTO_FOLDER_PROPERTY);

        const folder = DriveApp.getFolderById(folderId);
        const file = DriveApp.getFileById(photoId);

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
          throw new Error("ไฟล์ภาพไม่อยู่ในโฟลเดอร์หลักฐาน");
        }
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

/* ---------- ดูภาพหลักฐาน (เฉพาะ Admin) ---------- */

function apiGetPhoto(data) {
  try {
    if (!data || !validateAdminSession_(data.token)) {
      throw new Error("กรุณาเข้าสู่ระบบผู้ดูแลเพื่อดูภาพ");
    }

    const fileId = String(data.fileId || "").trim();

    if (!fileId) {
      throw new Error("ไม่พบรหัสภาพ");
    }

    const folderId = PropertiesService.getScriptProperties()
      .getProperty(CONFIG.PHOTO_FOLDER_PROPERTY);

    const folder = DriveApp.getFolderById(folderId);
    const file = DriveApp.getFileById(fileId);

    if (file.isTrashed()) {
      throw new Error("ไม่พบภาพ");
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
      success: true,
      mimeType: mime,
      data: Utilities.base64Encode(bytes)
    };

  } catch (error) {
    return {
      success: false,
      message: error.message
    };
  }
}

/* ---------- ดูภาพหลักฐานสำหรับทุกคน ---------- */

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

    const fileId = String(row[6] || "").trim();

    if (!fileId) {
      throw new Error("รายการนี้ไม่มีภาพหลักฐาน");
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
      success: true,
      mimeType: mime,
      data: Utilities.base64Encode(bytes)
    };

  } catch (error) {
    return {
      success: false,
      message: error.message
    };
  }
}

/* ---------- รับคำขอจากเว็บไซต์ผ่าน server.js ---------- */


function doPost(e) {
  try {
    const request = JSON.parse(
      e.postData.contents || "{}"
    );

    const apiName = request.name;
    const args = Array.isArray(request.args)
      ? request.args
      : [];

    let result;

    switch (apiName) {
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

    return ContentService
      .createTextOutput(JSON.stringify(result))
      .setMimeType(ContentService.MimeType.JSON);

  } catch (error) {
    return ContentService
      .createTextOutput(JSON.stringify({
        success: false,
        message: error.message || "เกิดข้อผิดพลาดในระบบ"
      }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}
