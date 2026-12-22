
// ======================================
// CLOUDDOC - DOCUMENT PROCESSING PLATFORM
// ======================================

const API_BASE_URL =
    "https://8womr6ric4.execute-api.ap-southeast-2.amazonaws.com";

const MAX_FILE_SIZE = 10 * 1024 * 1024;

const ALLOWED_EXTENSIONS = [
    "pdf",
    "png",
    "jpg",
    "jpeg"
];

const STORAGE_KEY = "clouddocDocuments";

let selectedFile = null;
let selectedDocumentId = null;
let isProcessing = false;
let documents = [];
let toastTimer;


// ======================================
// DOM ELEMENTS
// ======================================

const fileInput = document.getElementById("fileInput");
const browseBtn = document.getElementById("browseBtn");
const dropZone = document.getElementById("dropZone");
const processBtn = document.getElementById("processBtn");

const selectedFileBox = document.getElementById("selectedFile");
const selectedFileName = document.getElementById("selectedFileName");
const selectedFileSize = document.getElementById("selectedFileSize");

const uploadProgress = document.getElementById("uploadProgress");
const progressBar = document.getElementById("progressBar");
const progressPercentage = document.getElementById("progressPercentage");
const progressStatus = document.getElementById("progressStatus");

const documentTable = document.getElementById("documentTable");
const searchInput = document.getElementById("searchInput");
const statusFilter = document.getElementById("statusFilter");

const extractedText = document.getElementById("extractedText");
const copyTextBtn = document.getElementById("copyTextBtn");
const downloadTextBtn = document.getElementById("downloadTextBtn");


// ======================================
// AWS API HEALTH CHECK
// ======================================

async function checkAPIHealth() {

    const systemStatus =
        document.getElementById("systemStatus");

    systemStatus.textContent = "Connecting to AWS...";

    try {

        const response = await fetch(
            `${API_BASE_URL}/health`,
            {
                method: "GET"
            }
        );

        if (!response.ok) {
            throw new Error("API connection failed");
        }

        const data = await response.json();

        console.log("AWS API Response:", data);

        if (data.status !== "healthy") {
            throw new Error("API is unhealthy");
        }

        systemStatus.textContent =
            "AWS Connected (Demo Mode)";

        showToast(
            "CloudDoc API connected successfully."
        );

    } catch (error) {

        systemStatus.textContent =
            "AWS Disconnected (Demo Mode)";

        console.error("AWS Connection Error:", error);

        showToast(
            "Unable to connect to AWS API.",
            true
        );

    }

}


// ======================================
// LOCAL STORAGE
// ======================================

function loadDocuments() {

    try {

        const saved = JSON.parse(
            localStorage.getItem(STORAGE_KEY)
        );

        documents = Array.isArray(saved) ? saved : [];

        documents.forEach(doc => {

            if (doc.status === "Processing") {

                doc.status = "Failed";
                doc.text = "";

            }

        });

        saveDocuments();

    } catch {

        documents = [];

    }

}


function saveDocuments() {

    try {

        localStorage.setItem(
            STORAGE_KEY,
            JSON.stringify(documents)
        );

    } catch {

        showToast(
            "Unable to save local records.",
            true
        );

    }

}


// ======================================
// FILE SIZE FORMAT
// ======================================

function formatFileSize(bytes) {

    if (bytes < 1024) {

        return bytes + " B";

    }

    if (bytes < 1024 * 1024) {

        return (bytes / 1024).toFixed(2) + " KB";

    }

    return (bytes / (1024 * 1024)).toFixed(2) + " MB";

}


// ======================================
// FILE SELECTION
// ======================================

browseBtn.addEventListener("click", () => {

    if (!isProcessing) {

        fileInput.click();

    }

});


fileInput.addEventListener("change", () => {

    if (fileInput.files.length > 0) {

        selectFile(fileInput.files[0]);

    }

});


function selectFile(file) {

    if (isProcessing) return;

    const extension = file.name
        .split(".")
        .pop()
        .toLowerCase();

    if (!ALLOWED_EXTENSIONS.includes(extension)) {

        showToast(
            "Only PDF, PNG, JPG and JPEG files are allowed.",
            true
        );

        return;

    }

    if (file.size > MAX_FILE_SIZE) {

        showToast(
            "File size must not exceed 10 MB.",
            true
        );

        return;

    }

    if (file.size === 0) {

        showToast(
            "The selected file is empty.",
            true
        );

        return;

    }

    selectedFile = file;

    selectedFileName.textContent = file.name;

    selectedFileSize.textContent =
        formatFileSize(file.size);

    selectedFileBox.hidden = false;

    uploadProgress.hidden = true;

    processBtn.disabled = false;

    showToast("Document selected successfully.");

}


// ======================================
// DRAG AND DROP
// ======================================

dropZone.addEventListener("dragover", event => {

    event.preventDefault();

    if (!isProcessing) {

        dropZone.classList.add("drag-over");

    }

});


dropZone.addEventListener("dragleave", () => {

    dropZone.classList.remove("drag-over");

});


dropZone.addEventListener("drop", event => {

    event.preventDefault();

    dropZone.classList.remove("drag-over");

    if (isProcessing) return;

    if (event.dataTransfer.files.length > 0) {

        selectFile(event.dataTransfer.files[0]);

    }

});


// ======================================
// REMOVE SELECTED FILE
// ======================================

document.getElementById("removeFileBtn")
    .addEventListener("click", () => {

        if (!isProcessing) {

            clearSelectedFile();

        }

    });


function clearSelectedFile() {

    selectedFile = null;

    fileInput.value = "";

    selectedFileBox.hidden = true;

    processBtn.disabled = true;

}


// ======================================
// UPLOAD PROGRESS
// ======================================

function updateProgress(percent, message) {

    progressBar.style.width = percent + "%";

    progressPercentage.textContent = percent + "%";

    progressStatus.textContent = message;

}


function delay(ms) {

    return new Promise(
        resolve => setTimeout(resolve, ms)
    );

}


// ======================================
// DEMO DOCUMENT PROCESSING
// ======================================

processBtn.addEventListener(
    "click",
    processDocument
);


async function processDocument() {

    if (!selectedFile || isProcessing) return;

    isProcessing = true;

    processBtn.disabled = true;

    browseBtn.disabled = true;

    document.getElementById(
        "removeFileBtn"
    ).disabled = true;

    uploadProgress.hidden = false;

    const file = selectedFile;

    const documentRecord = {

        id: "DOC-" + Date.now(),

        name: file.name,

        type: file.name
            .split(".")
            .pop()
            .toUpperCase(),

        size: file.size,

        date: new Date().toISOString(),

        status: "Processing",

        text: "",

        demo: true

    };

    documents.unshift(documentRecord);

    saveDocuments();

    renderDocuments();

    try {

        updateProgress(
            0,
            "Starting demo upload..."
        );

        for (
            let progress = 10;
            progress <= 100;
            progress += 10
        ) {

            await delay(150);

            updateProgress(
                progress,
                "Simulating upload..."
            );

        }

        updateProgress(
            100,
            "Simulating document processing..."
        );

        await delay(1800);

        documentRecord.text =
            generateDemoText(file);

        documentRecord.status = "Completed";

        saveDocuments();

        renderDocuments();

        viewDocument(documentRecord.id);

        updateProgress(
            100,
            "Demo processing completed!"
        );

        showToast(
            "Demo processing completed successfully."
        );

    } catch (error) {

        console.error(
            "Processing Error:",
            error
        );

        documentRecord.status = "Failed";

        documentRecord.text = "";

        saveDocuments();

        renderDocuments();

        updateProgress(
            0,
            "Processing failed."
        );

        showToast(
            "Document processing failed.",
            true
        );

    } finally {

        isProcessing = false;

        browseBtn.disabled = false;

        document.getElementById(
            "removeFileBtn"
        ).disabled = false;

        clearSelectedFile();

    }

}


// ======================================
// DEMO TEXT GENERATOR
// ======================================

function generateDemoText(file) {

    return `CLOUDDOC - DEMONSTRATION RESULT

File Name: ${file.name}
File Size: ${formatFileSize(file.size)}
Processing Mode: Simulation

----------------------------------------

SAMPLE DOCUMENT TEXT

This is sample text generated for testing
the CloudDoc frontend interface.

No actual text has been extracted from
your uploaded document.

AWS API Gateway health-check integration
has been configured.

PLANNED PROCESSING WORKFLOW

1. API Gateway receives the upload request.

2. Lambda generates a pre-signed S3 URL.

3. The document is uploaded to Amazon S3.

4. Amazon S3 triggers the processing Lambda.

5. AWS Lambda extracts PDF text using pypdf.

6. Processing results are stored in DynamoDB.

7. The frontend retrieves results via API.

----------------------------------------

End of demonstration result.`;

}


// ======================================
// DASHBOARD STATISTICS
// ======================================

function updateDashboard() {

    document.getElementById(
        "totalDocuments"
    ).textContent = documents.length;

    document.getElementById(
        "processedDocuments"
    ).textContent = documents.filter(
        doc => doc.status === "Completed"
    ).length;

    document.getElementById(
        "processingDocuments"
    ).textContent = documents.filter(
        doc => doc.status === "Processing"
    ).length;

    document.getElementById(
        "failedDocuments"
    ).textContent = documents.filter(
        doc => doc.status === "Failed"
    ).length;

}


// ======================================
// RENDER DOCUMENT HISTORY
// ======================================

function renderDocuments() {

    const search =
        searchInput.value.toLowerCase().trim();

    const status = statusFilter.value;

    const filtered = documents.filter(doc => {

        const matchesSearch =
            doc.name.toLowerCase().includes(search) ||
            doc.id.toLowerCase().includes(search);

        const matchesStatus =
            !status || doc.status === status;

        return matchesSearch && matchesStatus;

    });

    documentTable.replaceChildren();

    filtered.forEach(doc => {

        const row = document.createElement("tr");

        const values = [

            doc.id,

            doc.name,

            doc.type,

            formatFileSize(doc.size),

            new Date(doc.date).toLocaleString()

        ];

        values.forEach(value => {

            const cell =
                document.createElement("td");

            cell.textContent = value;

            row.appendChild(cell);

        });


        // Status Badge

        const statusCell =
            document.createElement("td");

        const badge =
            document.createElement("span");

        badge.className =
            "status-badge status-" +
            doc.status.toLowerCase();

        badge.textContent = doc.status;

        statusCell.appendChild(badge);

        row.appendChild(statusCell);


        // Action Buttons

        const actions =
            document.createElement("td");

        const viewBtn =
            document.createElement("button");

        viewBtn.className = "action-btn";

        viewBtn.innerHTML =
            '<i class="fa-solid fa-eye"></i>';

        viewBtn.title = "View Document";

        viewBtn.setAttribute(
            "aria-label",
            "View " + doc.name
        );

        viewBtn.disabled =
            doc.status !== "Completed";

        viewBtn.addEventListener("click", () => {

            viewDocument(doc.id);

        });


        // Delete Button

        const deleteBtn =
            document.createElement("button");

        deleteBtn.className =
            "action-btn delete-btn";

        deleteBtn.innerHTML =
            '<i class="fa-solid fa-trash"></i>';

        deleteBtn.title = "Delete Document";

        deleteBtn.setAttribute(
            "aria-label",
            "Delete " + doc.name
        );

        deleteBtn.disabled =
            doc.status === "Processing";

        deleteBtn.addEventListener("click", () => {

            deleteDocument(doc.id);

        });

        actions.append(
            viewBtn,
            deleteBtn
        );

        row.appendChild(actions);

        documentTable.appendChild(row);

    });


    // Empty State

    if (filtered.length === 0) {

        const row =
            document.createElement("tr");

        const cell =
            document.createElement("td");

        cell.colSpan = 7;

        cell.className = "empty-state";

        cell.textContent = "No documents found.";

        row.appendChild(cell);

        documentTable.appendChild(row);

    }

    document.getElementById(
        "recordCount"
    ).textContent =
        `Showing ${filtered.length} of ${documents.length} documents`;

    updateDashboard();

}


// ======================================
// VIEW EXTRACTED TEXT
// ======================================

function viewDocument(id) {

    const doc = documents.find(
        item => item.id === id
    );

    if (!doc || doc.status !== "Completed") return;

    selectedDocumentId = id;

    document.getElementById(
        "resultFileName"
    ).textContent = doc.name;

    extractedText.textContent = doc.text;

    const words = doc.text.trim()
        ? doc.text.trim().split(/\s+/).length
        : 0;

    document.getElementById(
        "wordCount"
    ).textContent = words;

    copyTextBtn.disabled = false;

    downloadTextBtn.disabled = false;

    document.getElementById("results")
        .scrollIntoView({
            behavior: "smooth"
        });

}


// ======================================
// COPY TEXT
// ======================================

copyTextBtn.addEventListener("click", async () => {

    const doc = documents.find(
        item => item.id === selectedDocumentId
    );

    if (!doc) return;

    try {

        await navigator.clipboard.writeText(
            doc.text
        );

        showToast(
            "Text copied successfully."
        );

    } catch {

        showToast(
            "Unable to copy text.",
            true
        );

    }

});


// ======================================
// DOWNLOAD TEXT
// ======================================

downloadTextBtn.addEventListener("click", () => {

    const doc = documents.find(
        item => item.id === selectedDocumentId
    );

    if (!doc) return;

    const blob = new Blob(

        [doc.text],

        {
            type: "text/plain;charset=utf-8"
        }

    );

    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");

    link.href = url;

    link.download =
        doc.name.replace(/\.[^.]+$/, "") +
        (doc.demo ? "-demo-result.txt" : "-result.txt");

    document.body.appendChild(link);

    link.click();

    link.remove();

    setTimeout(
        () => URL.revokeObjectURL(url),
        1000
    );

    showToast(
        "Document result downloaded."
    );

});


// ======================================
// DELETE DOCUMENT
// ======================================

function deleteDocument(id) {

    const doc = documents.find(
        item => item.id === id
    );

    if (!doc || doc.status === "Processing") return;

    const confirmed = confirm(
        "Are you sure you want to delete this document record?"
    );

    if (!confirmed) return;

    documents = documents.filter(
        doc => doc.id !== id
    );

    if (selectedDocumentId === id) {

        resetTextViewer();

    }

    saveDocuments();

    renderDocuments();

    showToast(
        "Document record deleted successfully."
    );

}


// ======================================
// RESET TEXT VIEWER
// ======================================

function resetTextViewer() {

    selectedDocumentId = null;

    document.getElementById(
        "resultFileName"
    ).textContent = "Not selected";

    document.getElementById(
        "wordCount"
    ).textContent = "0";

    extractedText.textContent =
        "Select a processed document to view extracted text.";

    copyTextBtn.disabled = true;

    downloadTextBtn.disabled = true;

}


// ======================================
// SEARCH, FILTER AND REFRESH
// ======================================

searchInput.addEventListener(
    "input",
    renderDocuments
);

statusFilter.addEventListener(
    "change",
    renderDocuments
);

document.getElementById("refreshBtn")
    .addEventListener("click", () => {

        renderDocuments();

        checkAPIHealth();

    });


// ======================================
// SIDEBAR NAVIGATION
// ======================================

document.querySelectorAll(".nav-link")
    .forEach(link => {

        link.addEventListener("click", () => {

            document.querySelectorAll(".nav-link")
                .forEach(item => {

                    item.classList.remove("active");

                });

            link.classList.add("active");

        });

    });


// ======================================
// TOAST NOTIFICATIONS
// ======================================

function showToast(message, error = false) {

    const toast = document.getElementById("toast");

    toast.textContent = message;

    toast.classList.toggle("error", error);

    toast.classList.add("show");

    clearTimeout(toastTimer);

    toastTimer = setTimeout(() => {

        toast.classList.remove("show");

    }, 3000);

}


// ======================================
// INITIALIZE CLOUDDOC
// ======================================

loadDocuments();

renderDocuments();

resetTextViewer();

checkAPIHealth();

console.log("CloudDoc initialized successfully.");

console.log("AWS API Gateway:", API_BASE_URL);
