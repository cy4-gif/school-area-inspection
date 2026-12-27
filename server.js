
const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = 3000;
const HOST = "127.0.0.1";

// Google Apps Script Web App
const GAS_URL =
  "https://script.google.com/macros/s/AKfycbxxR5RRPtbnZ-eJF8Prpb1K91vw2vDTiHpjWE_189iwpfvJW9y_Y2h02j6Jn67Z7sJz/exec";

const ROOT = __dirname;

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon"
};

const server = http.createServer(async (req, res) => {
  try {

    // ==================================
    // API: Local server -> Google Apps Script
    // ==================================
    if (req.method === "POST" && req.url === "/api") {

      let body = "";

      req.on("data", chunk => {
        body += chunk;

        if (body.length > 8 * 1024 * 1024) {
          req.destroy();
        }
      });

      req.on("end", async () => {
        try {

          console.log("\n========== API REQUEST ==========");
          console.log("Request:", body.substring(0, 500));

          const response = await fetch(GAS_URL, {
            method: "POST",
            headers: {
              "Content-Type": "application/json"
            },
            body: body,
            redirect: "follow"
          });

          const result = await response.text();
          const contentType =
            response.headers.get("content-type") || "";

          // แสดงข้อมูลสำหรับตรวจสอบใน Terminal
          console.log("GAS Status:", response.status);
          console.log("GAS URL:", response.url);
          console.log("GAS Content-Type:", contentType);
          console.log("GAS Response:", result.substring(0, 500));
          console.log("=================================\n");

          // ตรวจสอบว่าคำตอบเป็น JSON หรือไม่
          try {
            JSON.parse(result);
          } catch (parseError) {

            res.writeHead(502, {
              "Content-Type": "application/json; charset=utf-8",
              "Cache-Control": "no-store"
            });

            res.end(JSON.stringify({
              success: false,
              message: "Google Apps Script ส่งข้อมูลกลับมาไม่ใช่ JSON",
              status: response.status,
              contentType: contentType,
              responsePreview: result.substring(0, 500)
            }));

            return;
          }

          // ส่ง JSON กลับไปยังเว็บไซต์
          res.writeHead(response.status, {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store"
          });

          res.end(result);

        } catch (error) {

          console.error("GAS CONNECTION ERROR:", error);

          res.writeHead(502, {
            "Content-Type": "application/json; charset=utf-8"
          });

          res.end(JSON.stringify({
            success: false,
            message: "เชื่อมต่อ Google Apps Script ไม่สำเร็จ",
            error: error.message
          }));
        }
      });

      return;
    }

    // ==================================
    // Serve website files
    // ==================================

    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405);
      res.end("Method Not Allowed");
      return;
    }

    let requestedPath = decodeURIComponent(
      (req.url || "/").split("?")[0]
    );

    if (requestedPath === "/") {
      requestedPath = "/Index.html";
    }

    const filePath = path.resolve(
      ROOT,
      "." + requestedPath
    );

    if (!filePath.startsWith(ROOT + path.sep)) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }

    fs.readFile(filePath, (error, content) => {

      if (error) {
        res.writeHead(404, {
          "Content-Type": "text/plain; charset=utf-8"
        });

        res.end("ไม่พบไฟล์: " + requestedPath);
        return;
      }

      const ext = path.extname(filePath).toLowerCase();

      res.writeHead(200, {
        "Content-Type":
          MIME_TYPES[ext] || "application/octet-stream",
        "Cache-Control": "no-store"
      });

      res.end(
        req.method === "HEAD" ? undefined : content
      );
    });

  } catch (error) {

    console.error("SERVER ERROR:", error);

    res.writeHead(500, {
      "Content-Type": "text/plain; charset=utf-8"
    });

    res.end("Server Error: " + error.message);
  }
});

// ==================================
// Start server
// ==================================

server.listen(PORT, HOST, () => {
  console.log("ระบบตรวจเขตพื้นที่โรงเรียนพร้อมใช้งาน");
  console.log(`เปิดเว็บไซต์ที่ http://${HOST}:${PORT}`);
});
