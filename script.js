



// ======================================
// CLOUDDOC AWS CONFIGURATION
// ======================================

const API_BASE_URL =
    "https://8womr6ric4.execute-api.ap-southeast-2.amazonaws.com";

const COGNITO_DOMAIN =
    "https://ap-southeast-2fpcizngzm.auth.ap-southeast-2.amazoncognito.com";

const CLIENT_ID =
    "2cj98i95jg7gnihnhjq3beqse4";

const REDIRECT_URI =
    window.location.hostname === "prashankpandey28.github.io"
        ? "https://prashankpandey28.github.io/clouddoc-frontend/"
        : "http://127.0.0.1:3000/frontend/index.html";


const AUTH_KEY = "clouddoc.auth";
const PKCE_KEY = "clouddoc.pkce";

const $ = id => document.getElementById(id);

let documents = [];
let selectedFile = null;
let viewed = null;
let busy = false;
let toastTimer;

// ======================================
// COGNITO AUTHENTICATION
// ======================================

function base64url(bytes) {
    return btoa(String.fromCharCode(...bytes))
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/, "");
}

function randomValue() {
    return base64url(
        crypto.getRandomValues(new Uint8Array(32))
    );
}

function getSession() {
    try {
        const session = JSON.parse(
            sessionStorage.getItem(AUTH_KEY)
        );

        return session?.accessToken &&
            session.expiresAt > Date.now()
            ? session
            : null;

    } catch {
        return null;
    }
}

// ======================================
// SIGN IN
// ======================================

async function signIn() {

    const verifier = randomValue();
    const state = randomValue();

    const challenge = base64url(
        new Uint8Array(
            await crypto.subtle.digest(
                "SHA-256",
                new TextEncoder().encode(verifier)
            )
        )
    );

    sessionStorage.setItem(
        PKCE_KEY,
        JSON.stringify({ verifier, state })
    );

    const params = new URLSearchParams({
        client_id: CLIENT_ID,
        response_type: "code",
        redirect_uri: REDIRECT_URI,
        scope: "openid email",
        state: state,
        code_challenge: challenge,
        code_challenge_method: "S256"
    });

    location.assign(
        `${COGNITO_DOMAIN}/oauth2/authorize?${params}`
    );
}

// ======================================
// LOGIN CALLBACK
// ======================================

async function handleCallback() {

    const params = new URLSearchParams(location.search);

    if (!params.has("code") && !params.has("error")) {
        return;
    }

    history.replaceState(null, "", location.pathname);

    const pending = JSON.parse(
        sessionStorage.getItem(PKCE_KEY) || "null"
    );

    sessionStorage.removeItem(PKCE_KEY);
    sessionStorage.removeItem(AUTH_KEY);

    if (
        params.has("error") ||
        !pending ||
        pending.state !== params.get("state")
    ) {
        throw new Error(
            "Login verification failed. Sign in again."
        );
    }

    const response = await fetch(
        `${COGNITO_DOMAIN}/oauth2/token`,
        {
            method: "POST",
            headers: {
                "Content-Type":
                    "application/x-www-form-urlencoded"
            },
            body: new URLSearchParams({
                grant_type: "authorization_code",
                client_id: CLIENT_ID,
                code: params.get("code"),
                redirect_uri: REDIRECT_URI,
                code_verifier: pending.verifier
            })
        }
    );

    if (!response.ok) {
        throw new Error("Cognito token exchange failed.");
    }

    const tokens = await response.json();

    sessionStorage.setItem(
        AUTH_KEY,
        JSON.stringify({
            accessToken: tokens.access_token,
            expiresAt:
                Date.now() + tokens.expires_in * 1000
        })
    );
}

// ======================================
// SIGN OUT
// ======================================

function signOut() {

    sessionStorage.removeItem(AUTH_KEY);
    sessionStorage.removeItem(PKCE_KEY);

    documents = [];

    renderDocuments();
    resetTextViewer();

    const params = new URLSearchParams({
        client_id: CLIENT_ID,
        logout_uri: REDIRECT_URI
    });

    location.assign(
        `${COGNITO_DOMAIN}/logout?${params}`
    );
}

// ======================================
// AUTHENTICATED API REQUEST
// ======================================

async function authenticatedFetch(path, options = {}) {

    const session = getSession();

    if (!session) {
        throw new Error("Please sign in first.");
    }

    const headers = new Headers(options.headers);

    headers.set(
        "Authorization",
        `Bearer ${session.accessToken}`
    );

    return fetch(`${API_BASE_URL}${path}`, {
        ...options,
        headers
    });
}

async function readResponse(response) {

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
        throw new Error(
            `HTTP ${response.status}: ${
                data.message || response.statusText
            }`
        );
    }

    return data;
}

// ======================================
// NOTIFICATIONS
// ======================================

function showToast(message, error = false) {

    const toast = $("toast");

    toast.textContent = message;
    toast.classList.add("show");
    toast.classList.toggle("error", error);

    console[error ? "error" : "log"](message);

    clearTimeout(toastTimer);

    toastTimer = setTimeout(() => {
        toast.classList.remove("show");
    }, 5000);
}

// ======================================
// FILE UTILITIES
// ======================================

function formatSize(size) {

    if (size == null || !Number.isFinite(Number(size))) {
        return "—";
    }

    if (size < 1024) {
        return `${size} B`;
    }

    if (size < 1048576) {
        return `${(size / 1024).toFixed(1)} KB`;
    }

    return `${(size / 1048576).toFixed(1)} MB`;
}

function statusOf(document) {

    const status = String(
        document.status || "Unknown"
    ).toLowerCase();

    if (["processed", "completed", "success"].includes(status)) {
        return "Completed";
    }

    if (["processing", "pending", "uploaded"].includes(status)) {
        return "Processing";
    }

    if (["failed", "error", "no text found"].includes(status)) {
        return "Failed";
    }

    return String(document.status || "Unknown");
}

function nameOf(document) {
    return document.filename ||
        document.file_name ||
        document.key ||
        "Unnamed PDF";
}

// ======================================
// API HEALTH CHECK
// ======================================

async function checkAPIHealth() {

    try {

        const response = await fetch(
            `${API_BASE_URL}/health`
        );

        await readResponse(response);

        $("systemStatus").textContent =
            "AWS API Connected";

        console.log("AWS API connected successfully.");

    } catch (error) {

        $("systemStatus").textContent = "API Offline";

        console.error("Health check:", error.message);
    }
}

// ======================================
// LOAD DOCUMENTS FROM DYNAMODB VIA API
// ======================================

async function loadDocuments() {

    if (!getSession()) {
        documents = [];
        renderDocuments();
        return;
    }

    try {

        const response = await authenticatedFetch(
            "/documents"
        );

        const data = await readResponse(response);

        const list = Array.isArray(data)
            ? data
            : data.documents ?? data.items;

        if (!Array.isArray(list)) {
            throw new Error(
                "Unexpected documents response format."
            );
        }

        documents = list;

        renderDocuments();

        console.log("Documents loaded:", documents.length);

    } catch (error) {

        showToast(
            "Document retrieval failed: " + error.message,
            true
        );
    }
}

// ======================================
// RENDER DASHBOARD AND DOCUMENT TABLE
// ======================================

function renderDocuments() {

    $("totalDocuments").textContent = documents.length;

    $("processedDocuments").textContent =
        documents.filter(
            d => statusOf(d) === "Completed"
        ).length;

    $("processingDocuments").textContent =
        documents.filter(
            d => statusOf(d) === "Processing"
        ).length;

    $("failedDocuments").textContent =
        documents.filter(
            d => statusOf(d) === "Failed"
        ).length;

    const search = $("searchInput").value.toLowerCase();
    const filter = $("statusFilter").value;

    const filtered = documents.filter(d => {

        const matchesSearch = (
            nameOf(d) + " " + (d.document_id || "")
        ).toLowerCase().includes(search);

        const matchesStatus =
            !filter || statusOf(d) === filter;

        return matchesSearch && matchesStatus;
    });

    const table = $("documentTable");

    table.replaceChildren();

    for (const document of filtered) {

        const row = table.insertRow();

        const date = new Date(
            document.last_modified ||
            document.upload_date ||
            document.created_at ||
            ""
        );

        const values = [
            document.document_id || "—",
            nameOf(document),
            "PDF",
            formatSize(document.file_size ?? document.size),
            Number.isNaN(date.getTime())
                ? "—"
                : date.toLocaleString(),
            statusOf(document)
        ];

        for (const value of values) {
            row.insertCell().textContent = value;
        }

        const button = window.document.createElement("button");

        button.type = "button";
        button.className = "secondary-btn";
        button.textContent = "View";

        button.disabled =
            typeof document.extracted_text !== "string";

        button.onclick = () => viewDocument(document);

        row.insertCell().append(button);
    }

    if (!filtered.length) {

        const cell = table.insertRow().insertCell();

        cell.colSpan = 7;
        cell.className = "empty-state";
        cell.textContent = "No documents to display.";
    }

    $("recordCount").textContent =
        `Showing ${filtered.length} documents`;
}

// ======================================
// EXTRACTED TEXT VIEWER
// ======================================

function resetTextViewer() {

    viewed = null;

    $("resultFileName").textContent = "Not selected";
    $("wordCount").textContent = "0";

    $("extractedText").textContent =
        "Select a processed document to view extracted text.";

    $("copyTextBtn").disabled = true;
    $("downloadTextBtn").disabled = true;
}

function viewDocument(document) {

    viewed = document;

    const text = document.extracted_text || "";

    $("resultFileName").textContent = nameOf(document);

    $("wordCount").textContent = text.trim()
        ? text.trim().split(/\s+/).length
        : 0;

    $("extractedText").textContent =
        text || "No text found.";

    $("copyTextBtn").disabled = !text;
    $("downloadTextBtn").disabled = !text;

    location.hash = "results";
}

// ======================================
// SELECT PDF FILE
// ======================================

function selectFile(file) {

    if (busy || !file) {
        return;
    }

    if (
        !/\.pdf$/i.test(file.name) ||
        file.size > 10 * 1024 * 1024 ||
        !file.size
    ) {
        showToast(
            "Choose a non-empty PDF up to 10 MB.",
            true
        );

        return;
    }

    selectedFile = file;

    $("selectedFile").hidden = false;
    $("selectedFileName").textContent = file.name;
    $("selectedFileSize").textContent = formatSize(file.size);
    $("processBtn").disabled = false;
}

function clearFile() {

    selectedFile = null;

    $("fileInput").value = "";
    $("selectedFile").hidden = true;
    $("processBtn").disabled = true;
}

// ======================================
// UPLOAD PROGRESS
// ======================================

function progress(percent, message) {

    $("uploadProgress").hidden = false;

    $("progressBar").style.width = percent + "%";

    $("progressPercentage").textContent =
        percent + "%";

    $("progressStatus").textContent = message;
}

// ======================================
// UPLOAD PDF TO AMAZON S3
// ======================================

async function uploadDocument() {

    if (busy || !selectedFile) {
        return;
    }

    if (!getSession()) {
        showToast("Please sign in first.", true);
        return;
    }

    busy = true;

    $("processBtn").disabled = true;
    $("removeFileBtn").disabled = true;

    const file = selectedFile;

    try {

        progress(0, "Requesting upload URL...");

        const response = await authenticatedFetch(
            "/upload",
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    filename: file.name
                })
            }
        );

        const data = await readResponse(response);

        if (!data.upload_url) {
            throw new Error("Missing upload URL.");
        }

        progress(10, "Uploading PDF to Amazon S3...");

        await new Promise((resolve, reject) => {

            const xhr = new XMLHttpRequest();

            xhr.open("PUT", data.upload_url);

            xhr.setRequestHeader(
                "Content-Type",
                "application/pdf"
            );

            xhr.upload.onprogress = event => {

                if (event.lengthComputable) {

                    const percent = 10 + Math.round(
                        85 * event.loaded / event.total
                    );

                    progress(percent, "Uploading PDF...");
                }
            };

            xhr.onload = () => {

                if (xhr.status >= 200 && xhr.status < 300) {
                    resolve();
                } else {
                    reject(
                        new Error("S3 upload HTTP " + xhr.status)
                    );
                }
            };

            xhr.onerror = () => reject(
                new Error(
                    "S3 upload failed. Check network and S3 CORS."
                )
            );

            xhr.send(file);
        });

        progress(
            100,
            "Uploaded — processing asynchronously"
        );

        clearFile();

        showToast(
            "PDF uploaded. Refresh document history to check processing."
        );

        await loadDocuments();

    } catch (error) {

        progress(0, "Upload failed");

        showToast(error.message, true);

    } finally {

        busy = false;

        $("processBtn").disabled = !selectedFile;
        $("removeFileBtn").disabled = false;
    }
}

// ======================================
// INITIALIZE CLOUDDOC
// ======================================

async function initializeCloudDoc() {

    const authButton = document.createElement("button");

    authButton.className = "secondary-btn";

    authButton.style.cssText = `
        padding: 10px 20px;
        cursor: pointer;
        border-radius: 8px;
        background: #2563eb;
        color: white;
        border: none;
    `;

    document.querySelector(".topbar").append(authButton);

    try {

        await handleCallback();

    } catch (error) {

        showToast(error.message, true);
    }

    const session = getSession();

    authButton.textContent = session
        ? "Sign out"
        : "Sign in";

    authButton.onclick = () => {

        if (getSession()) {
            signOut();
        } else {
            signIn().catch(error => {
                showToast(error.message, true);
            });
        }
    };

    // PDF file selection

    $("fileInput").accept = ".pdf";

    const fileInfo = document.querySelector(
        "#dropZone .file-info"
    );

    if (fileInfo) {
        fileInfo.textContent = "Supported formats: PDF";
    }

    $("browseBtn").onclick = () => {
        $("fileInput").click();
    };

    $("fileInput").onchange = event => {
        selectFile(event.target.files[0]);
    };

    $("removeFileBtn").onclick = () => {
        if (!busy) {
            clearFile();
        }
    };

    $("processBtn").onclick = uploadDocument;

    // Drag and drop

    const dropZone = $("dropZone");

    dropZone.ondragover = event => {
        event.preventDefault();
    };

    dropZone.ondrop = event => {
        event.preventDefault();
        selectFile(event.dataTransfer.files[0]);
    };

    // Document history

    $("refreshBtn").onclick = loadDocuments;
    $("searchInput").oninput = renderDocuments;
    $("statusFilter").onchange = renderDocuments;

    // Copy extracted text

    $("copyTextBtn").onclick = async () => {

        if (!viewed) return;

        try {

            await navigator.clipboard.writeText(
                viewed.extracted_text
            );

            showToast("Text copied.");

        } catch (error) {

            showToast(error.message, true);
        }
    };

    // Download extracted text

    $("downloadTextBtn").onclick = () => {

        if (!viewed) return;

        const blob = new Blob(
            [viewed.extracted_text],
            { type: "text/plain" }
        );

        const url = URL.createObjectURL(blob);

        const link = document.createElement("a");

        link.href = url;

        link.download =
            nameOf(viewed).replace(/\.pdf$/i, "") + ".txt";

        link.click();

        setTimeout(() => {
            URL.revokeObjectURL(url);
        }, 1000);
    };

    // Sidebar navigation

    document.querySelectorAll(".nav-link").forEach(link => {

        link.addEventListener("click", () => {

            document.querySelectorAll(".nav-link")
                .forEach(item => {
                    item.classList.remove("active");
                });

            link.classList.add("active");
        });
    });

    // Initialize dashboard

    clearFile();
    resetTextViewer();
    renderDocuments();

    await checkAPIHealth();

    if (session) {

        await loadDocuments();

        setTimeout(() => {

            if (!getSession()) {

                sessionStorage.removeItem(AUTH_KEY);

                location.reload();
            }

        }, Math.max(
            0,
            session.expiresAt - Date.now()
        ));
    }

    console.log("CloudDoc initialized successfully.");
    console.log("AWS API Gateway:", API_BASE_URL);
    console.log("Cognito authentication configured.");
}

// ======================================
// START APPLICATION
// ======================================

initializeCloudDoc().catch(error => {
    showToast(error.message, true);
});
