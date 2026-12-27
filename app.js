/* =========================================
   SCHOOL AREA INSPECTION SYSTEM
   APP.JS
========================================= */

// URL Google Apps Script Web App
const API_URL = "https://script.google.com/macros/s/AKfycbxxR5RRPtbnZ-eJF8Prpb1K91vw2vDTiHpjWE_189iwpfvJW9y_Y2h02j6Jn67Z7sJz/exec";

// สถานะของระบบ
let areas = [];
let history = [];
let adminToken = sessionStorage.getItem("school_inspection_token") || "";

// ========================================
// 1. ฟังก์ชันเรียก API
// ========================================

async function apiGet(action = "") {
  const url = action
    ? API_URL + "?action=" + encodeURIComponent(action)
    : API_URL;

  const response = await fetch(url, {
    method: "GET",
    redirect: "follow",
    cache: "no-store"
  });

  if (!response.ok) {
    throw new Error("ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้");
  }

  return await response.json();
}

async function apiPost(data) {
  const response = await fetch(API_URL, {
    method: "POST",
    redirect: "follow",
    headers: {
      "Content-Type": "text/plain;charset=UTF-8"
    },
    body: JSON.stringify(data)
  });

  if (!response.ok) {
    throw new Error("ไม่สามารถส่งข้อมูลไปยังเซิร์ฟเวอร์ได้");
  }

  return await response.json();
}

// ========================================
// 2. โหลดและแสดงภาพหลักฐาน
// ========================================

const photoCache = new Map();

async function getPhotoDataUrl(fileId) {
  if (!fileId) {
    throw new Error("ไม่พบรหัสภาพ");
  }

  if (!photoCache.has(fileId)) {
    const url = API_URL +
      "?action=photo&fileId=" +
      encodeURIComponent(fileId);

    const request = fetch(url, {
      method: "GET",
      redirect: "follow"
    })
      .then(response => {
        if (!response.ok) {
          throw new Error("โหลดภาพไม่สำเร็จ");
        }

        return response.json();
      })
      .then(result => {
        if (!result.success) {
          throw new Error(
            result.message || "ไม่พบภาพหลักฐาน"
          );
        }

        return "data:" +
          result.mimeType +
          ";base64," +
          result.data;
      });

    photoCache.set(fileId, request);
  }

  try {
    return await photoCache.get(fileId);
  } catch (error) {
    photoCache.delete(fileId);
    throw error;
  }
}

function appendInspectionPhoto(container, fileId) {
  if (!fileId) return;

  const wrap = createElement(
    "div",
    "inspection-photo-wrap"
  );

  const label = createElement(
    "p",
    "inspection-photo-label",
    "ภาพหลักฐาน"
  );

  const img = createElement(
    "img",
    "inspection-photo"
  );

  img.alt = "ภาพหลักฐานการตรวจ";
  img.loading = "lazy";

  wrap.append(label, img);
  container.appendChild(wrap);

  getPhotoDataUrl(fileId)
    .then(url => {
      img.src = url;
    })
    .catch(error => {
      img.alt = "ไม่สามารถโหลดภาพหลักฐานได้";
      img.classList.add("photo-error");

      label.textContent =
        "ไม่สามารถโหลดภาพหลักฐานได้";

      console.error("Photo loading error:", error);
    });
}

// ========================================
// 3. เครื่องมือช่วยแสดงข้อมูล
// ========================================

function createElement(tag, className, text) {
  const element = document.createElement(tag);

  if (className) {
    element.className = className;
  }

  if (text !== undefined) {
    element.textContent = text;
  }

  return element;
}

function getStatusClass(status) {
  const map = {
    "ผ่าน": "pass",
    "ไม่ผ่าน": "fail",
    "ยังไม่ได้ตรวจ": "pending",
    "รอแก้ไข": "waiting"
  };

  return map[status] || "pending";
}

function formatThaiDate(dateString) {
  if (!dateString) return "-";

  const date = new Date(dateString);

  if (isNaN(date.getTime())) {
    return String(dateString);
  }

  return date.toLocaleDateString("th-TH", {
    year: "numeric",
    month: "long",
    day: "numeric"
  });
}

function setMessage(elementId, message, type = "") {
  const element = document.getElementById(elementId);

  if (!element) return;

  element.textContent = message;
  element.className = "message " + type;
}

// ========================================
// 4. โหลดข้อมูลสาธารณะ
// ========================================

async function loadPublicData() {
  const areaList = document.getElementById("areaList");
  const historyList = document.getElementById("historyList");

  areaList.textContent = "กำลังโหลดข้อมูล...";
  historyList.textContent = "กำลังโหลดประวัติ...";

  try {
    const result = await apiGet("publicData");

    if (!result.success) {
      throw new Error(
        result.message || "โหลดข้อมูลไม่สำเร็จ"
      );
    }

    areas = Array.isArray(result.areas)
      ? result.areas
      : [];

    history = Array.isArray(result.history)
      ? result.history
      : [];

    renderAreas();
    renderHistory();
    updateSummary();
    updateAreaSelect();

  } catch (error) {
    areaList.textContent =
      "โหลดข้อมูลไม่สำเร็จ: " + error.message;

    historyList.textContent =
      "ไม่สามารถโหลดประวัติการตรวจได้";

    console.error("Load data error:", error);
  }
}

// ========================================
// 5. แสดงรายการจุดตรวจและภาพหลักฐาน
// ========================================

function renderAreas() {
  const areaList = document.getElementById("areaList");

  areaList.replaceChildren();

  if (areas.length === 0) {
    areaList.appendChild(
      createElement(
        "p",
        "loading",
        "ยังไม่มีข้อมูลจุดตรวจ"
      )
    );

    return;
  }

  areas.forEach(area => {
    const card = createElement("div", "area-card");

    const info = createElement("div", "area-info");

    const name = createElement(
      "h3",
      "",
      area.name
    );

    const status = createElement(
      "span",
      "status " + getStatusClass(area.status),
      area.status
    );

    info.append(name, status);
    card.appendChild(info);

    if (area.lastInspection) {
      const last = area.lastInspection;

      const detail = createElement(
        "p",
        "area-detail",
        "ตรวจล่าสุด: " +
        formatThaiDate(last.date) +
        " เวลา " +
        (last.time || "-")
      );

      detail.style.marginTop = "8px";
      detail.style.color = "#64748b";
      detail.style.fontSize = "13px";

      card.appendChild(detail);

      // แสดงภาพหลักฐานของผลตรวจล่าสุด
      if (last.photoFileId) {
        appendInspectionPhoto(
          card,
          last.photoFileId
        );
      }
    }

    areaList.appendChild(card);
  });
}

// ========================================
// 6. แสดงประวัติย้อนหลังและภาพหลักฐาน
// ========================================

function renderHistory() {
  const historyList = document.getElementById("historyList");

  historyList.replaceChildren();

  if (history.length === 0) {
    historyList.appendChild(
      createElement(
        "p",
        "loading",
        "ยังไม่มีประวัติการตรวจ"
      )
    );

    return;
  }

  history.forEach(item => {
    const card = createElement("div", "history-card");

    const heading = createElement(
      "h3",
      "",
      item.area || "ไม่ระบุจุดตรวจ"
    );

    const status = createElement(
      "span",
      "status " + getStatusClass(item.status),
      item.status
    );

    const date = createElement(
      "p",
      "",
      "วันที่: " +
      formatThaiDate(item.date) +
      " เวลา: " +
      (item.time || "-")
    );

    const inspector = createElement(
      "p",
      "",
      "ผู้ตรวจ: " +
      (item.inspector || "-")
    );

    const details = createElement(
      "p",
      "",
      "รายละเอียด: " +
      (item.details || "ไม่มีรายละเอียดเพิ่มเติม")
    );

    card.append(
      heading,
      status,
      date,
      inspector,
      details
    );

    // แสดงภาพหลักฐาน
    if (item.photoFileId) {
      appendInspectionPhoto(
        card,
        item.photoFileId
      );

    } else if (item.photoAvailable) {
      card.appendChild(
        createElement(
          "p",
          "",
          "มีภาพหลักฐานแนบอยู่ในระบบ แต่ยังไม่มีรหัสภาพสำหรับแสดง"
        )
      );
    }

    historyList.appendChild(card);
  });
}

// ========================================
// 7. สรุปจำนวนสถานะ
// ========================================

function updateSummary() {
  const total = areas.length;

  const passed = areas.filter(
    item => item.status === "ผ่าน"
  ).length;

  const failed = areas.filter(
    item => item.status === "ไม่ผ่าน"
  ).length;

  const pending = areas.filter(
    item =>
      item.status === "ยังไม่ได้ตรวจ" ||
      item.status === "รอแก้ไข"
  ).length;

  document.getElementById("totalCount").textContent = total;
  document.getElementById("passCount").textContent = passed;
  document.getElementById("failCount").textContent = failed;
  document.getElementById("pendingCount").textContent = pending;
}

// ========================================
// 8. เติมรายการจุดตรวจในแบบฟอร์ม Admin
// ========================================

function updateAreaSelect() {
  const select = document.getElementById("areaSelect");

  select.replaceChildren();

  const defaultOption = document.createElement("option");

  defaultOption.value = "";
  defaultOption.textContent = "กรุณาเลือกจุดตรวจ";

  select.appendChild(defaultOption);

  areas.forEach(area => {
    const option = document.createElement("option");

    option.value = area.name;
    option.textContent = area.name;

    select.appendChild(option);
  });
}

// ========================================
// 9. เปิดและปิดหน้าต่าง Login
// ========================================

function openLogin() {
  document.getElementById("loginModal").hidden = false;
  document.getElementById("username").focus();
}

function closeLogin() {
  document.getElementById("loginModal").hidden = true;
  document.getElementById("loginForm").reset();

  setMessage("loginMessage", "");
}

// ========================================
// 10. แสดงหน้าจัดการ Admin
// ========================================

function showAdminPanel() {
  document.getElementById("adminPanel").hidden = false;
  document.getElementById("loginButton").hidden = true;
  document.getElementById("loginModal").hidden = true;
}

function hideAdminPanel() {
  document.getElementById("adminPanel").hidden = true;
  document.getElementById("loginButton").hidden = false;
}

// ========================================
// 11. เข้าสู่ระบบ Admin
// ========================================

async function handleLogin(event) {
  event.preventDefault();

  const username = document.getElementById("username").value.trim();
  const password = document.getElementById("password").value;

  const button = document.querySelector(
    "#loginForm button[type='submit']"
  );

  button.disabled = true;
  button.textContent = "กำลังตรวจสอบ...";

  setMessage("loginMessage", "");

  try {
    const result = await apiPost({
      action: "login",
      username: username,
      password: password
    });

    if (!result.success) {
      throw new Error(
        result.message || "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง"
      );
    }

    adminToken = result.token;

    sessionStorage.setItem(
      "school_inspection_token",
      adminToken
    );

    closeLogin();
    showAdminPanel();

    alert("เข้าสู่ระบบสำเร็จ");

  } catch (error) {
    setMessage(
      "loginMessage",
      error.message,
      "error"
    );

  } finally {
    button.disabled = false;
    button.textContent = "เข้าสู่ระบบ";
  }
}

// ========================================
// 12. ออกจากระบบ
// ========================================

async function handleLogout() {
  try {
    if (adminToken) {
      await apiPost({
        action: "logout",
        token: adminToken
      });
    }

  } catch (error) {
    console.error("Logout error:", error);
  }

  adminToken = "";

  sessionStorage.removeItem(
    "school_inspection_token"
  );

  document.getElementById("inspectionForm").reset();

  document.getElementById("photoPreview").hidden = true;

  hideAdminPanel();

  alert("ออกจากระบบแล้ว");
}

// ========================================
// 13. แปลงภาพให้มีขนาดเหมาะสม
// ========================================

function compressImage(file) {
  return new Promise((resolve, reject) => {
    if (!file.type.match(/^image\/(jpeg|png|webp)$/)) {
      reject(
        new Error("รองรับเฉพาะ JPG, PNG และ WEBP")
      );

      return;
    }

    const reader = new FileReader();

    reader.onload = event => {
      const image = new Image();

      image.onload = () => {
        const maxSize = 1600;

        let width = image.width;
        let height = image.height;

        if (width > maxSize || height > maxSize) {
          const ratio = Math.min(
            maxSize / width,
            maxSize / height
          );

          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }

        const canvas = document.createElement("canvas");

        canvas.width = width;
        canvas.height = height;

        const context = canvas.getContext("2d");

        context.drawImage(
          image,
          0,
          0,
          width,
          height
        );

        resolve(
          canvas.toDataURL("image/jpeg", 0.82)
        );
      };

      image.onerror = () => {
        reject(
          new Error("ไม่สามารถอ่านไฟล์ภาพได้")
        );
      };

      image.src = event.target.result;
    };

    reader.onerror = () => {
      reject(
        new Error("เกิดข้อผิดพลาดในการอ่านไฟล์")
      );
    };

    reader.readAsDataURL(file);
  });
}

// ========================================
// 14. แสดงภาพตัวอย่างก่อนบันทึก
// ========================================

function handlePhotoPreview() {
  const input = document.getElementById("photoInput");
  const preview = document.getElementById("photoPreview");

  const file = input.files[0];

  if (!file) {
    preview.hidden = true;
    preview.removeAttribute("src");
    return;
  }

  if (file.size > 10 * 1024 * 1024) {
    alert("ไฟล์ต้นฉบับต้องมีขนาดไม่เกิน 10 MB");

    input.value = "";
    preview.hidden = true;

    return;
  }

  const reader = new FileReader();

  reader.onload = event => {
    preview.src = event.target.result;
    preview.hidden = false;
  };

  reader.readAsDataURL(file);
}

// ========================================
// 15. อัปโหลดภาพหลักฐาน
// ========================================

async function uploadPhoto(file) {
  const imageData = await compressImage(file);

  const result = await apiPost({
    action: "uploadPhoto",
    token: adminToken,
    fileName: file.name.replace(/\.[^.]+$/, "") + ".jpg",
    image: imageData
  });

  if (!result.success) {
    throw new Error(
      result.message || "อัปโหลดภาพไม่สำเร็จ"
    );
  }

  return result.fileId;
}

// ========================================
// 16. บันทึกผลการตรวจ
// ========================================

async function handleSaveInspection(event) {
  event.preventDefault();

  if (!adminToken) {
    alert("กรุณาเข้าสู่ระบบ Admin ใหม่");

    hideAdminPanel();
    openLogin();

    return;
  }

  const area = document.getElementById("areaSelect").value;
  const status = document.getElementById("statusSelect").value;
  const details = document.getElementById("details").value.trim();
  const inspector = document.getElementById("inspector").value.trim();
  const photoFile = document.getElementById("photoInput").files[0];

  if (!area || !inspector) {
    alert("กรุณากรอกข้อมูลให้ครบถ้วน");
    return;
  }

  if (status === "ไม่ผ่าน" && !details) {
    alert("กรุณาระบุรายละเอียดปัญหา");
    return;
  }

  if (status === "ไม่ผ่าน" && !photoFile) {
    alert("กรุณาแนบรูปภาพหลักฐาน");
    return;
  }

  const button = document.getElementById("saveButton");

  button.disabled = true;
  button.textContent = "กำลังบันทึก...";

  setMessage("saveMessage", "");

  try {
    let photoFileId = "";

    // อัปโหลดภาพก่อนบันทึกผลตรวจ
    if (photoFile) {
      setMessage(
        "saveMessage",
        "กำลังอัปโหลดภาพหลักฐาน..."
      );

      photoFileId = await uploadPhoto(photoFile);
    }

    setMessage(
      "saveMessage",
      "กำลังบันทึกข้อมูล..."
    );

    const result = await apiPost({
      action: "saveInspection",
      token: adminToken,
      area: area,
      status: status,
      details: details,
      photoFileId: photoFileId,
      inspector: inspector
    });

    if (!result.success) {
      if (
        result.message &&
        result.message.includes("เข้าสู่ระบบ")
      ) {
        adminToken = "";

        sessionStorage.removeItem(
          "school_inspection_token"
        );

        hideAdminPanel();
        openLogin();
      }

      throw new Error(
        result.message || "บันทึกข้อมูลไม่สำเร็จ"
      );
    }

    setMessage(
      "saveMessage",
      "บันทึกผลการตรวจสำเร็จ",
      "success"
    );

    document.getElementById("inspectionForm").reset();

    document.getElementById("photoPreview").hidden = true;

    await loadPublicData();

    alert("บันทึกผลการตรวจเรียบร้อยแล้ว");

  } catch (error) {
    setMessage(
      "saveMessage",
      error.message,
      "error"
    );

    console.error("Save error:", error);

  } finally {
    button.disabled = false;
    button.textContent = "บันทึกผลการตรวจ";
  }
}

// ========================================
// 17. แสดงวันที่ปัจจุบัน
// ========================================

function showCurrentDate() {
  const date = new Date();

  document.getElementById("currentDate").textContent =
    date.toLocaleDateString("th-TH", {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric"
    });
}

// ========================================
// 18. เริ่มต้นระบบ
// ========================================

document.addEventListener("DOMContentLoaded", () => {

  showCurrentDate();

  loadPublicData();

  // ปุ่มเข้าสู่ระบบ
  document.getElementById("loginButton")
    .addEventListener("click", openLogin);

  // ปุ่มปิดหน้าต่าง
  document.getElementById("closeLogin")
    .addEventListener("click", closeLogin);

  // คลิกพื้นหลังเพื่อปิดหน้าต่าง
  document.getElementById("loginModal")
    .addEventListener("click", event => {
      if (event.target.id === "loginModal") {
        closeLogin();
      }
    });

  // ฟอร์ม Login
  document.getElementById("loginForm")
    .addEventListener("submit", handleLogin);

  // ออกจากระบบ
  document.getElementById("logoutButton")
    .addEventListener("click", handleLogout);

  // ฟอร์มบันทึกผลตรวจ
  document.getElementById("inspectionForm")
    .addEventListener("submit", handleSaveInspection);

  // เลือกรูปภาพ
  document.getElementById("photoInput")
    .addEventListener("change", handlePhotoPreview);

  // รีเฟรชข้อมูล
  document.getElementById("refreshButton")
    .addEventListener("click", loadPublicData);

  // คืนสถานะ Admin หากยังมี Session ในแท็บนี้
  if (adminToken) {
    showAdminPanel();
  }

});

/* =========================================
   FIX SIDEBAR MENU + ADD AREA
========================================= */

// ควบคุมการสลับหน้า
function switchView(viewId) {
  const allowedViews = [
    "overviewView",
    "historyView",
    "inspectionView",
    "addAreaView"
  ];

  if (!allowedViews.includes(viewId)) return;

  // ซ่อนทุกหน้า
  allowedViews.forEach(id => {
    const page = document.getElementById(id);
    if (page) page.hidden = true;
  });

  // แสดงหน้าที่เลือก
  document.getElementById(viewId).hidden = false;

  // เปลี่ยนสถานะเมนู
  document.querySelectorAll(".nav-button").forEach(button => {
    button.classList.toggle(
      "active",
      button.dataset.view === viewId
    );
  });

  if (viewId === "addAreaView") {
    renderExistingAreas();
  }
}

// ปรับการแสดงผลเมื่อเข้าสู่ระบบ
function showAdminPanel() {
  document.getElementById("adminPanel").hidden = false;
  document.getElementById("loginButton").hidden = true;
  document.getElementById("logoutButton").hidden = false;

  document.querySelectorAll(".admin-nav").forEach(button => {
    button.hidden = false;
  });

  document.getElementById("publicAdminSection").hidden = true;
  document.getElementById("loginModal").hidden = true;
}

// ปรับการแสดงผลเมื่อออกจากระบบ
function hideAdminPanel() {
  document.getElementById("adminPanel").hidden = true;
  document.getElementById("loginButton").hidden = false;
  document.getElementById("logoutButton").hidden = true;

  document.querySelectorAll(".admin-nav").forEach(button => {
    button.hidden = true;
  });

  document.getElementById("publicAdminSection").hidden = false;

  switchView("overviewView");
}

// แสดงรายการจุดตรวจที่มีอยู่
function renderExistingAreas() {
  const list = document.getElementById("existingAreaList");
  if (!list) return;

  list.replaceChildren();

  if (!areas.length) {
    list.textContent = "ยังไม่มีจุดตรวจ";
    return;
  }

  areas.forEach((area, index) => {
    const item = document.createElement("div");
    item.className = "existing-area-item";
    item.textContent = (index + 1) + ". " + area.name;
    list.appendChild(item);
  });
}

// เพิ่มจุดตรวจใหม่
async function handleAddArea(event) {
  event.preventDefault();

  if (!adminToken) {
    alert("กรุณาเข้าสู่ระบบ Admin ก่อน");
    openLogin();
    return;
  }

  const input = document.getElementById("addAreaName");
  const button = document.getElementById("addAreaButton");
  const name = input.value.trim();

  if (!name) {
    setMessage("addAreaMessage", "กรุณากรอกชื่อจุดตรวจ", "error");
    return;
  }

  button.disabled = true;
  button.textContent = "กำลังเพิ่ม...";

  try {
    const result = await apiPost({
      action: "addArea",
      token: adminToken,
      name: name
    });

    if (!result.success) {
      throw new Error(result.message || "เพิ่มจุดตรวจไม่สำเร็จ");
    }

    setMessage(
      "addAreaMessage",
      "เพิ่มจุดตรวจสำเร็จ",
      "success"
    );

    input.value = "";

    await loadPublicData();
    renderExistingAreas();

    alert("เพิ่มจุดตรวจเรียบร้อยแล้ว");

  } catch (error) {
    setMessage(
      "addAreaMessage",
      error.message,
      "error"
    );

    console.error("Add area error:", error);

  } finally {
    button.disabled = false;
    button.textContent = "เพิ่มจุดตรวจ";
  }
}

// เชื่อมปุ่มเมนูและแบบฟอร์ม
document.addEventListener("DOMContentLoaded", () => {

  // เมนู Sidebar
  document.querySelectorAll(".nav-button").forEach(button => {
    button.addEventListener("click", () => {
      if (button.classList.contains("admin-nav") && !adminToken) {
        openLogin();
        return;
      }

      switchView(button.dataset.view);
    });
  });

  // ปุ่มเข้าสู่ระบบในหน้าแรก
  const publicLogin = document.getElementById("publicLoginButton");

  if (publicLogin) {
    publicLogin.addEventListener("click", openLogin);
  }

  // ฟอร์มเพิ่มจุดตรวจ
  const addAreaForm = document.getElementById("addAreaForm");

  if (addAreaForm) {
    addAreaForm.addEventListener("submit", handleAddArea);
  }

  // แสดงหน้าเริ่มต้น
  switchView("overviewView");

  // คืนสถานะ Admin หากมี Session
  if (adminToken) {
    showAdminPanel();
  } else {
    hideAdminPanel();
  }
});
