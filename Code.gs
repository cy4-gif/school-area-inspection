
/* =========================================
   SCHOOL AREA INSPECTION SYSTEM
   Google Apps Script - Code.gs
   HTML SERVICE VERSION
========================================= */


/* =========================================
   1. สร้างฐานข้อมูล
   ใช้เฉพาะกรณีสร้างฐานข้อมูลครั้งแรก
========================================= */

function setupDatabase() {
  const props = PropertiesService.getScriptProperties();

  let spreadsheetId = props.getProperty("SPREADSHEET_ID");
  let ss;

  if (spreadsheetId) {
    ss = SpreadsheetApp.openById(spreadsheetId);
  } else {
    ss = SpreadsheetApp.create("ฐานข้อมูลระบบตรวจเขตพื้นที่โรงเรียน");
    spreadsheetId = ss.getId();
    props.setProperty("SPREADSHEET_ID", spreadsheetId);
  }

  createSheet(ss, "Areas", ["ID", "ชื่อจุดตรวจ", "สถานะ"]);

  createSheet(ss, "Inspections", [
    "ID", "วันที่ตรวจ", "เวลาตรวจ", "จุดตรวจ",
    "ผลตรวจ", "รายละเอียดปัญหา", "รูปภาพ", "ผู้ตรวจ"
  ]);

  createSheet(ss, "Admin", [
    "Username", "PasswordHash", "ชื่อผู้ตรวจ", "สถานะ"
  ]);

  const areaSheet = ss.getSheetByName("Areas");

  if (areaSheet.getLastRow() <= 1) {
    const areas = [
      [1, "อาคารเรียน", "ยังไม่ได้ตรวจ"],
      [2, "โรงอาหาร", "ยังไม่ได้ตรวจ"],
      [3, "ห้องน้ำ", "ยังไม่ได้ตรวจ"],
      [4, "สนามกีฬา", "ยังไม่ได้ตรวจ"],
      [5, "สวนหย่อม", "ยังไม่ได้ตรวจ"],
      [6, "บริเวณหน้าโรงเรียน", "ยังไม่ได้ตรวจ"]
    ];

    areaSheet.getRange(2, 1, areas.length, 3).setValues(areas);
  }

  ["Areas", "Inspections", "Admin"].forEach(name => {
    const sheet = ss.getSheetByName(name);
    sheet.setFrozenRows(1);

    sheet.getRange(1, 1, 1, sheet.getLastColumn())
      .setFontWeight("bold")
      .setBackground("#164477")
      .setFontColor("#ffffff");

    sheet.autoResizeColumns(1, sheet.getLastColumn());
  });

  Logger.log("สร้างฐานข้อมูลสำเร็จ");
  Logger.log(ss.getUrl());
}


function createSheet(ss, name, headers) {
  let sheet = ss.getSheetByName(name);

  if (!sheet) {
    sheet = ss.insertSheet(name);
  }

  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  }
}


/* =========================================
   2. ทดสอบโฟลเดอร์ Google Drive
========================================= */

function testPhotoFolder() {
  const folderId = PropertiesService.getScriptProperties()
    .getProperty("PHOTO_FOLDER_ID");

  if (!folderId) {
    throw new Error("ไม่พบ PHOTO_FOLDER_ID");
  }

  const folder = DriveApp.getFolderById(folderId);

  Logger.log("เชื่อมต่อโฟลเดอร์สำเร็จ");
  Logger.log("ชื่อโฟลเดอร์: " + folder.getName());
  Logger.log("Folder ID: " + folder.getId());
}


/* =========================================
   3. เข้ารหัสรหัสผ่าน Admin
========================================= */

function hashAdminPassword_(password, salt) {
  let hash = salt + ":" + password;

  for (let i = 0; i < 20000; i++) {
    const digest = Utilities.computeDigest(
      Utilities.DigestAlgorithm.SHA_256,
      hash,
      Utilities.Charset.UTF_8
    );

    hash = Utilities.base64Encode(digest);
  }

  return hash;
}


/* =========================================
   4. สร้างบัญชี Admin ครั้งแรก
   ห้ามเรียกซ้ำเมื่อมีบัญชีแล้ว
========================================= */

function initializeAdmin() {
  const props = PropertiesService.getScriptProperties();

  const username = props.getProperty("ADMIN_USERNAME");
  const password = props.getProperty("ADMIN_INITIAL_PASSWORD");

  if (!username || !password) {
    throw new Error("ไม่พบ ADMIN_USERNAME หรือ ADMIN_INITIAL_PASSWORD");
  }

  if (password.length < 12) {
    throw new Error("รหัสผ่านต้องมีอย่างน้อย 12 ตัวอักษร");
  }

  const spreadsheetId = props.getProperty("SPREADSHEET_ID");

  if (!spreadsheetId) {
    throw new Error("ไม่พบ SPREADSHEET_ID");
  }

  const ss = SpreadsheetApp.openById(spreadsheetId);
  const sheet = ss.getSheetByName("Admin");

  if (!sheet) {
    throw new Error("ไม่พบชีต Admin");
  }

  if (sheet.getLastRow() >= 2) {
    throw new Error("พบข้อมูล Admin อยู่แล้ว กรุณาตรวจสอบก่อน");
  }

  const salt = Utilities.getUuid();
  const passwordHash = hashAdminPassword_(password, salt);

  sheet.appendRow([
    username,
    salt + "$" + passwordHash,
    "ผู้ดูแลระบบ",
    "ใช้งาน"
  ]);

  props.deleteProperty("ADMIN_INITIAL_PASSWORD");

  Logger.log("สร้างบัญชี Admin สำเร็จ");
}


/* =========================================
   5. เข้าสู่ระบบ Admin
========================================= */

function loginAdmin(username, password) {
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
        message: "เข้าสู่ระบบไม่สำเร็จหลายครั้ง กรุณารอสักครู่"
      };
    }

    const spreadsheetId = PropertiesService.getScriptProperties()
      .getProperty("SPREADSHEET_ID");

    if (!spreadsheetId) {
      throw new Error("ไม่พบ SPREADSHEET_ID");
    }

    const ss = SpreadsheetApp.openById(spreadsheetId);
    const sheet = ss.getSheetByName("Admin");

    if (!sheet || sheet.getLastRow() < 2) {
      throw new Error("ไม่พบข้อมูลบัญชี Admin");
    }

    const accounts = sheet.getRange(
      2, 1, sheet.getLastRow() - 1, 4
    ).getValues();

    const account = accounts.find(row =>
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
      throw new Error("รูปแบบรหัสผ่านไม่ถูกต้อง");
    }

    const enteredHash = hashAdminPassword_(password, stored[0]);

    if (enteredHash !== stored[1]) {
      cache.put(attemptKey, String(attempts + 1), 900);

      return {
        success: false,
        message: "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง"
      };
    }

    cache.remove(attemptKey);

    const token = Utilities.getUuid() + Utilities.getUuid();

    cache.put("admin_session_" + token, username, 21600);

    return {
      success: true,
      token: token,
      expiresIn: 21600,
      message: "เข้าสู่ระบบสำเร็จ"
    };

  } catch (error) {
    console.error(error);

    return {
      success: false,
      message: "เกิดข้อผิดพลาดในการเข้าสู่ระบบ"
    };
  }
}


/* =========================================
   6. ตรวจสอบ Session Admin
========================================= */

function validateAdminSession(token) {
  if (!token) return false;

  const username = CacheService.getScriptCache()
    .get("admin_session_" + token);

  return Boolean(username);
}


/* =========================================
   7. ออกจากระบบ Admin
========================================= */

function logoutAdmin(token) {
  if (token) {
    CacheService.getScriptCache()
      .remove("admin_session_" + token);
  }

  return {
    success: true,
    message: "ออกจากระบบแล้ว"
  };
}


/* =========================================
   8. อัปโหลดภาพหลักฐานไป Google Drive
========================================= */

function uploadInspectionPhoto(data) {
  try {
    if (!data || !validateAdminSession(data.token)) {
      throw new Error("กรุณาเข้าสู่ระบบ Admin ใหม่");
    }

    if (!data.image || !data.fileName) {
      throw new Error("ข้อมูลรูปภาพไม่ครบถ้วน");
    }

    const match = String(data.image).match(
      /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/
    );

    if (!match) {
      throw new Error("รองรับเฉพาะ JPG, PNG และ WEBP");
    }

    const mimeType = match[1];
    const decoded = Utilities.base64Decode(match[2]);

    if (decoded.length > 5 * 1024 * 1024) {
      throw new Error("รูปภาพต้องมีขนาดไม่เกิน 5 MB");
    }

    const folderId = PropertiesService.getScriptProperties()
      .getProperty("PHOTO_FOLDER_ID");

    if (!folderId) {
      throw new Error("ไม่พบ PHOTO_FOLDER_ID");
    }

    const folder = DriveApp.getFolderById(folderId);

    const safeName = String(data.fileName)
      .replace(/[\\/:*?"<>|]/g, "_")
      .substring(0, 100);

    const blob = Utilities.newBlob(decoded, mimeType, safeName);
    const file = folder.createFile(blob);

    // ไม่เปิดสิทธิ์สาธารณะให้รูปภาพโดยอัตโนมัติ

    return {
      success: true,
      fileId: file.getId(),
      message: "อัปโหลดรูปภาพสำเร็จ"
    };

  } catch (error) {
    return {
      success: false,
      message: error.message || "ไม่สามารถอัปโหลดรูปภาพได้"
    };
  }
}


/* =========================================
   9. บันทึกผลการตรวจ
========================================= */

function saveInspection(data) {
  const lock = LockService.getScriptLock();

  try {
    if (!data || !validateAdminSession(data.token)) {
      throw new Error("กรุณาเข้าสู่ระบบ Admin ใหม่");
    }

    const area = String(data.area || "").trim();
    const status = String(data.status || "").trim();
    const inspector = String(data.inspector || "").trim();
    const details = String(data.details || "").trim();
    const photoFileId = String(data.photoFileId || "").trim();

    if (!area || !status || !inspector) {
      throw new Error("กรุณากรอกข้อมูลให้ครบถ้วน");
    }

    const allowedStatuses = [
      "ผ่าน", "ไม่ผ่าน", "ยังไม่ได้ตรวจ", "รอแก้ไข"
    ];

    if (!allowedStatuses.includes(status)) {
      throw new Error("สถานะการตรวจไม่ถูกต้อง");
    }

    if (status === "ไม่ผ่าน" && !details) {
      throw new Error("กรุณาระบุรายละเอียดปัญหา");
    }

    if (status === "ไม่ผ่าน" && !photoFileId) {
      throw new Error("กรุณาแนบรูปภาพหลักฐาน");
    }

    const props = PropertiesService.getScriptProperties();
    const spreadsheetId = props.getProperty("SPREADSHEET_ID");

    if (!spreadsheetId) {
      throw new Error("ไม่พบ SPREADSHEET_ID");
    }

    const ss = SpreadsheetApp.openById(spreadsheetId);
    const sheet = ss.getSheetByName("Inspections");
    const areaSheet = ss.getSheetByName("Areas");

    if (!sheet || !areaSheet) {
      throw new Error("ไม่พบชีตข้อมูล");
    }

    const areaLastRow = areaSheet.getLastRow();

    const areaNames = areaLastRow > 1
      ? areaSheet.getRange(2, 2, areaLastRow - 1, 1)
          .getValues().flat().map(String)
      : [];

    if (!areaNames.includes(area)) {
      throw new Error("ไม่พบจุดตรวจนี้ในฐานข้อมูล");
    }

    if (photoFileId) {
      const folderId = props.getProperty("PHOTO_FOLDER_ID");

      if (!folderId) {
        throw new Error("ไม่พบ PHOTO_FOLDER_ID");
      }

      const folder = DriveApp.getFolderById(folderId);
      const file = DriveApp.getFileById(photoFileId);

      if (file.isTrashed()) {
        throw new Error("ไม่พบไฟล์ภาพหลักฐาน");
      }

      const parents = file.getParents();
      let belongsToFolder = false;

      while (parents.hasNext()) {
        if (parents.next().getId() === folder.getId()) {
          belongsToFolder = true;
          break;
        }
      }

      if (!belongsToFolder) {
        throw new Error("ไฟล์ภาพไม่อยู่ในโฟลเดอร์หลักฐาน");
      }
    }

    lock.waitLock(10000);

    try {
      const now = new Date();
      const timeZone = Session.getScriptTimeZone();
      const id = Utilities.getUuid();

      sheet.appendRow([
        id,
        Utilities.formatDate(now, timeZone, "yyyy-MM-dd"),
        Utilities.formatDate(now, timeZone, "HH:mm:ss"),
        area,
        status,
        details,
        photoFileId,
        inspector
      ]);

      return {
        success: true,
        id: id,
        message: "บันทึกผลการตรวจสำเร็จ"
      };

    } finally {
      lock.releaseLock();
    }

  } catch (error) {
    return {
      success: false,
      message: error.message || "ไม่สามารถบันทึกผลการตรวจได้"
    };
  }
}


/* =========================================
   10. เพิ่มจุดตรวจใหม่
========================================= */

function addInspectionArea(data) {
  const lock = LockService.getScriptLock();

  try {
    if (!data || !validateAdminSession(data.token)) {
      throw new Error("กรุณาเข้าสู่ระบบ Admin ใหม่");
    }

    const name = String(data.name || "").trim();

    if (!name) {
      throw new Error("กรุณากรอกชื่อจุดตรวจ");
    }

    if (name.length > 100) {
      throw new Error("ชื่อจุดตรวจต้องไม่เกิน 100 ตัวอักษร");
    }

    const spreadsheetId = PropertiesService.getScriptProperties()
      .getProperty("SPREADSHEET_ID");

    if (!spreadsheetId) {
      throw new Error("ไม่พบ SPREADSHEET_ID");
    }

    const ss = SpreadsheetApp.openById(spreadsheetId);
    const sheet = ss.getSheetByName("Areas");

    if (!sheet) {
      throw new Error("ไม่พบชีต Areas");
    }

    lock.waitLock(10000);

    try {
      const lastRow = sheet.getLastRow();

      const rows = lastRow > 1
        ? sheet.getRange(2, 1, lastRow - 1, 3).getValues()
        : [];

      const duplicate = rows.some(row =>
        String(row[1] || "").trim().toLowerCase() ===
        name.toLowerCase()
      );

      if (duplicate) {
        throw new Error("มีจุดตรวจชื่อนี้อยู่แล้ว");
      }

      const ids = rows
        .map(row => Number(row[0]))
        .filter(id => Number.isFinite(id) && id > 0);

      const newId = ids.length ? Math.max(...ids) + 1 : 1;

      sheet.appendRow([
        newId,
        name,
        "ยังไม่ได้ตรวจ"
      ]);

      return {
        success: true,
        area: {
          id: String(newId),
          name: name,
          status: "ยังไม่ได้ตรวจ"
        },
        message: "เพิ่มจุดตรวจสำเร็จ"
      };

    } finally {
      lock.releaseLock();
    }

  } catch (error) {
    return {
      success: false,
      message: error.message || "ไม่สามารถเพิ่มจุดตรวจได้"
    };
  }
}


/* =========================================
   11. อ่านข้อมูลจุดตรวจและประวัติ
========================================= */

function getPublicData_() {
  const spreadsheetId = PropertiesService.getScriptProperties()
    .getProperty("SPREADSHEET_ID");

  if (!spreadsheetId) {
    throw new Error("ไม่พบ SPREADSHEET_ID");
  }

  const ss = SpreadsheetApp.openById(spreadsheetId);
  const areaSheet = ss.getSheetByName("Areas");
  const inspectionSheet = ss.getSheetByName("Inspections");

  if (!areaSheet || !inspectionSheet) {
    throw new Error("ไม่พบชีตข้อมูล");
  }

  const areaRows = areaSheet.getLastRow() > 1
    ? areaSheet.getRange(2, 1, areaSheet.getLastRow() - 1, 3)
        .getValues()
    : [];

  const inspectionRows = inspectionSheet.getLastRow() > 1
    ? inspectionSheet.getRange(
        2, 1, inspectionSheet.getLastRow() - 1, 8
      ).getValues()
    : [];

  const history = inspectionRows.map(row => {
    const photoFileId = String(row[6] || "");

    return {
      id: String(row[0]),
      date: normalizeDate_(row[1]),
      time: normalizeTime_(row[2]),
      area: String(row[3]),
      status: String(row[4]),
      details: String(row[5]),
      photoAvailable: Boolean(photoFileId),
      photoFileId: photoFileId,
      inspector: String(row[7])
    };
  });

  history.sort((a, b) =>
    (b.date + " " + b.time).localeCompare(a.date + " " + a.time)
  );

  const areas = areaRows.map(row => {
    const name = String(row[1] || "");
    const latest = history.find(item => item.area === name);

    return {
      id: String(row[0]),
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
}


/* =========================================
   12. จัดรูปแบบวันที่และเวลา
========================================= */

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


/* =========================================
   13. อ่านรูปภาพจาก Google Drive
   ตรวจสอบสิทธิ์และไม่เปิดไฟล์เป็นสาธารณะ
========================================= */

function getPublicPhotoData_(fileId) {
  fileId = String(fileId || "").trim();

  if (!fileId) {
    throw new Error("ไม่พบรหัสรูปภาพ");
  }

  const folderId = PropertiesService.getScriptProperties()
    .getProperty("PHOTO_FOLDER_ID");

  if (!folderId) {
    throw new Error("ไม่พบโฟลเดอร์รูปภาพ");
  }

  const folder = DriveApp.getFolderById(folderId);
  const file = DriveApp.getFileById(fileId);

  if (file.isTrashed()) {
    throw new Error("ไม่พบรูปภาพ");
  }

  const parents = file.getParents();
  let belongsToFolder = false;

  while (parents.hasNext()) {
    if (parents.next().getId() === folder.getId()) {
      belongsToFolder = true;
      break;
    }
  }

  if (!belongsToFolder) {
    throw new Error("ไม่อนุญาตให้เข้าถึงรูปภาพนี้");
  }

  const blob = file.getBlob();
  const mimeType = blob.getContentType();

  if (!["image/jpeg", "image/png", "image/webp"].includes(mimeType)) {
    throw new Error("ชนิดไฟล์ภาพไม่รองรับ");
  }

  const bytes = blob.getBytes();

  if (bytes.length > 5 * 1024 * 1024) {
    throw new Error("ไฟล์ภาพมีขนาดใหญ่เกินไป");
  }

  return {
    success: true,
    mimeType: mimeType,
    data: Utilities.base64Encode(bytes)
  };
}


/* =========================================
   14. API สำหรับหน้าเว็บไซต์
   เรียกผ่าน google.script.run
========================================= */

function apiGetPublicData() {
  try {
    return getPublicData_();
  } catch (error) {
    return {
      success: false,
      message: error.message || "ไม่สามารถโหลดข้อมูลได้"
    };
  }
}


function apiLogin(username, password) {
  return loginAdmin(username, password);
}


function apiLogout(token) {
  return logoutAdmin(token);
}


function apiUploadPhoto(data) {
  return uploadInspectionPhoto(data);
}


function apiSaveInspection(data) {
  return saveInspection(data);
}


function apiAddArea(data) {
  return addInspectionArea(data);
}


function apiGetPhoto(fileId) {
  try {
    return getPublicPhotoData_(fileId);
  } catch (error) {
    return {
      success: false,
      message: error.message || "ไม่สามารถโหลดรูปภาพได้"
    };
  }
}


/* =========================================
   15. เปิดเว็บไซต์ด้วย HTML Service
   doGet ต้องมีเพียงฟังก์ชันเดียว
========================================= */

function doGet(e) {
  const action = e && e.parameter
    ? e.parameter.action
    : "";

  // รองรับการเรียกข้อมูลแบบ JSON เดิม
  if (action === "publicData") {
    try {
      return jsonResponse(getPublicData_());
    } catch (error) {
      return jsonResponse({
        success: false,
        message: error.message || "ไม่สามารถอ่านข้อมูลได้"
      });
    }
  }

  // รองรับการเรียกภาพแบบ JSON เดิม
  if (action === "photo") {
    try {
      return jsonResponse(
        getPublicPhotoData_(e.parameter.fileId)
      );
    } catch (error) {
      return jsonResponse({
        success: false,
        message: error.message || "ไม่สามารถโหลดรูปภาพได้"
      });
    }
  }

  // เปิดหน้าเว็บไซต์หลัก
  const template = HtmlService.createTemplateFromFile("Index");

  return template.evaluate()
    .setTitle("ระบบตรวจเขตพื้นที่โรงเรียน")
    .addMetaTag("viewport", "width=device-width, initial-scale=1");
}


/* =========================================
   16. แทรกไฟล์ HTML / CSS / JavaScript
========================================= */

function include(filename) {
  return HtmlService
    .createHtmlOutputFromFile(filename)
    .getContent();
}


/* =========================================
   17. ส่งข้อมูล JSON
   ใช้สำหรับ URL action แบบเดิม
========================================= */

function jsonResponse(data) {
  return ContentService
    .createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}
