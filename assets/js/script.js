document.addEventListener('DOMContentLoaded', () => {
    // UI Elements
    const dropzone = document.getElementById('dropzone');
    const fileInput = document.getElementById('file-input');
    const pdfViewer = document.getElementById('pdf-viewer');
    const thumbnailsContainer = document.getElementById('thumbnails-container');
    const docTitle = document.getElementById('doc-title');
    const docPages = document.getElementById('doc-pages');
    const downloadBtn = document.getElementById('download-btn');
    const zoomInBtn = document.getElementById('zoom-in');
    const zoomOutBtn = document.getElementById('zoom-out');
    const zoomLevelText = document.getElementById('zoom-level');
    const toolBtns = document.querySelectorAll('.tool-btn');
    const colorPicker = document.getElementById('text-color-picker');
    const boldToggleBtn = document.getElementById('bold-toggle-btn');

    boldToggleBtn.addEventListener('mousedown', (e) => {
        e.preventDefault(); // Prevents blur on editable div
    });

    // PDF State
    let currentPdf = null;
    let originalPdfBytes = null;
    let currentZoom = 1.0;
    const ZOOM_STEP = 0.25;
    const MIN_ZOOM = 0.5;
    const MAX_ZOOM = 3.0;

    let activeTool = 'select';

    // Tool Selection
    toolBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            toolBtns.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            activeTool = btn.dataset.tool;
            updateCursor();
        });
    });

    function updateCursor() {
        if (!currentPdf) return;
        const containers = document.querySelectorAll('.editor-layer');
        containers.forEach(layer => {
            layer.dataset.tool = activeTool;
            if (activeTool === 'select') layer.style.cursor = 'default';
            if (activeTool === 'edit') layer.style.cursor = 'default';
            if (activeTool === 'text') layer.style.cursor = 'text';
            if (activeTool === 'draw') layer.style.cursor = 'crosshair';
            if (activeTool === 'eraser') layer.style.cursor = 'cell';
            if (activeTool === 'highlight') layer.style.cursor = 'col-resize';

            if (activeTool !== 'select' && activeTool !== 'edit') {
                layer.classList.add('active');
            } else {
                layer.classList.remove('active');
            }
        });
    }

    // Drag & Drop
    dropzone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropzone.classList.add('dragover');
    });

    dropzone.addEventListener('dragleave', () => {
        dropzone.classList.remove('dragover');
    });

    dropzone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropzone.classList.remove('dragover');

        if (e.dataTransfer.files.length) {
            handleFile(e.dataTransfer.files[0]);
        }
    });

    fileInput.addEventListener('change', (e) => {
        if (e.target.files.length) {
            handleFile(e.target.files[0]);
        }
    });

    function handleFile(file) {
        if (file.type !== 'application/pdf') {
            alert('Please upload a valid PDF file.');
            return;
        }

        docTitle.textContent = file.name;

        const reader = new FileReader();
        reader.onload = function (e) {
            const buffer = e.target.result;
            originalPdfBytes = new Uint8Array(buffer.slice(0)); // Deep copy for pdf-lib export
            const renderData = new Uint8Array(buffer.slice(0)); // Deep copy for pdf.js render
            loadPDF(renderData);
        };
        reader.readAsArrayBuffer(file);
    }

    async function loadPDF(data) {
        try {
            pdfViewer.innerHTML = '';
            thumbnailsContainer.innerHTML = '';

            dropzone.classList.add('hidden');
            pdfViewer.classList.remove('hidden');
            downloadBtn.disabled = false;

            const loadingTask = pdfjsLib.getDocument(data);
            currentPdf = await loadingTask.promise;

            docPages.textContent = `${currentPdf.numPages} Pages`;

            for (let pageNum = 1; pageNum <= currentPdf.numPages; pageNum++) {
                await renderPage(pageNum);
                await renderThumbnail(pageNum);
            }

            updateCursor();

        } catch (error) {
            console.error('Error loading PDF:', error);
            alert('Error loading the PDF document.');
            dropzone.classList.remove('hidden');
            pdfViewer.classList.add('hidden');
            downloadBtn.disabled = true;
        }
    }

    async function renderPage(pageNum) {
        const page = await currentPdf.getPage(pageNum);
        const viewport = page.getViewport({ scale: currentZoom });

        const pageContainer = document.createElement('div');
        pageContainer.className = 'page-container';
        pageContainer.id = `page-${pageNum}`;
        pageContainer.dataset.pageNum = pageNum;
        pageContainer.style.width = `${viewport.width}px`;
        pageContainer.style.height = `${viewport.height}px`;

        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d');
        canvas.height = viewport.height;
        canvas.width = viewport.width;

        const editorLayer = document.createElement('div');
        editorLayer.className = 'editor-layer';
        editorLayer.dataset.pageNum = pageNum;

        const drawingCanvas = document.createElement('canvas');
        drawingCanvas.className = 'drawing-canvas';
        drawingCanvas.width = viewport.width;
        drawingCanvas.height = viewport.height;
        editorLayer.appendChild(drawingCanvas);

        // SMART EDIT TEXT LAYER
        const textLayer = document.createElement('div');
        textLayer.className = 'text-selection-layer';

        const textContent = await page.getTextContent();
        textContent.items.forEach(item => {
            if (!item.str.trim()) return; // skip empty spaces

            const div = document.createElement('div');
            div.className = 'pdf-text-item';
            div.textContent = item.str;

            // item.transform is [scaleX, skewY, skewX, scaleY, tx, ty]
            // tx and ty are in unscaled PDF units from bottom-left
            const pdfX = item.transform[4];
            const pdfY = item.transform[5];
            const pdfFontSize = item.transform[3] || Math.sqrt(item.transform[2] * item.transform[2] + item.transform[3] * item.transform[3]);

            const htmlX = pdfX * currentZoom;
            const htmlY = viewport.height - (pdfY * currentZoom);
            const htmlFontSize = pdfFontSize * currentZoom;

            div.style.left = `${htmlX}px`;
            div.style.top = `${htmlY - (htmlFontSize * 1.01)}px`; // Adjust ascent approx to 0.80 to prevent vertical jump
            div.style.fontSize = `${htmlFontSize}px`;
            div.style.fontFamily = item.fontName || 'sans-serif';
            const isBold = /bold|black|heavy/i.test(item.fontName || "");
            if (isBold) {
                div.style.fontWeight = 'bold';
                div.dataset.isBold = "true";
            } else {
                div.dataset.isBold = "false";
            }
            div.style.height = `${htmlFontSize * 1.2}px`;
            div.style.lineHeight = `${htmlFontSize * 1.2}px`; // Match line-height to height

            // Save original unscaled coords for export
            div.dataset.origX = pdfX;
            div.dataset.origY = pdfY;
            div.dataset.origFontSize = pdfFontSize;
            div.dataset.origWidth = item.width;
            div.dataset.origStr = item.str;
            div.dataset.origFont = item.fontName || '';

            // Edit Event
            div.addEventListener('click', (e) => {
                if (activeTool !== 'edit') return;

                // Transparent background requested by user
                div.style.backgroundColor = 'transparent';

                const targetWidth = item.width * currentZoom;
                
                // 2. Advanced Auto-Color Detection: Scan text area for background and text colors
                const scanWidth = Math.max(10, targetWidth);
                const scanHeight = Math.max(10, htmlFontSize * 1.5);
                const scanX = htmlX;
                const scanY = htmlY - htmlFontSize;

                let bestR = 0, bestG = 0, bestB = 0;
                let bgR = 255, bgG = 255, bgB = 255;
                let maxDiff = -1;

                try {
                    const safeX = Math.max(0, scanX);
                    const safeY = Math.max(0, scanY);
                    const safeW = Math.min(canvas.width - safeX, scanWidth);
                    const safeH = Math.min(canvas.height - safeY, scanHeight);
                    
                    if (safeW > 0 && safeH > 0) {
                        const textImgData = context.getImageData(safeX, safeY, safeW, safeH).data;
                        
                        // Find Background Color (Most frequent color)
                        const colorCounts = {};
                        let maxCount = 0;
                        for (let i = 0; i < textImgData.length; i += 4) {
                            if (textImgData[i + 3] < 50) continue;
                            const r = Math.round(textImgData[i] / 10) * 10;
                            const g = Math.round(textImgData[i+1] / 10) * 10;
                            const b = Math.round(textImgData[i+2] / 10) * 10;
                            const key = `${r},${g},${b}`;
                            colorCounts[key] = (colorCounts[key] || 0) + 1;
                            if (colorCounts[key] > maxCount) {
                                maxCount = colorCounts[key];
                                bgR = textImgData[i]; bgG = textImgData[i+1]; bgB = textImgData[i+2];
                            }
                        }

                        // Find Text Color (Highest contrast to Background)
                        for (let i = 0; i < textImgData.length; i += 4) {
                            if (textImgData[i + 3] < 50) continue;
                            const diff = Math.abs(textImgData[i] - bgR) + Math.abs(textImgData[i+1] - bgG) + Math.abs(textImgData[i+2] - bgB);
                            if (diff > maxDiff) {
                                maxDiff = diff;
                                bestR = textImgData[i]; bestG = textImgData[i+1]; bestB = textImgData[i+2];
                            }
                        }
                    }
                } catch (err) { console.warn("Color sample out of bounds"); }

                // Fallback if no contrast
                if (maxDiff < 30) {
                    const luma = 0.299 * bgR + 0.587 * bgG + 0.114 * bgB;
                    if (luma > 128) { bestR = 0; bestG = 0; bestB = 0; } 
                    else { bestR = 255; bestG = 255; bestB = 255; }
                }

                // Save background color for export whiteout
                div.dataset.bgR = bgR;
                div.dataset.bgG = bgG;
                div.dataset.bgB = bgB;

                const toHex = (c) => { const hex = Math.round(c).toString(16); return hex.length == 1 ? "0" + hex : hex; };
                const autoHexColor = `#${toHex(bestR)}${toHex(bestG)}${toHex(bestB)}`;

                // Auto-defined color sync
                div.style.color = `rgb(${bestR}, ${bestG}, ${bestB})`;
                colorPicker.value = autoHexColor; 

                // Update bold toggle state
                const isCurrentlyBold = div.dataset.isBold === "true";
                if (isCurrentlyBold) {
                    boldToggleBtn.classList.add('active');
                } else {
                    boldToggleBtn.classList.remove('active');
                }

                // Apply ScaleX to perfectly match PDF text width
                const currentWidth = div.getBoundingClientRect().width || targetWidth;
                const scaleX = targetWidth / currentWidth;
                div.style.transform = `scaleX(1)`;
                div.style.transformOrigin = 'left center';
                
                // Erase canvas text instantly on click to prevent double-vision "jumping"
                if (!div.dataset.cleared) {
                    context.clearRect(htmlX, htmlY - (htmlFontSize * 1.05), targetWidth + 5, htmlFontSize * 1.3);
                    div.dataset.cleared = "true";
                }

                div.contentEditable = true;
                div.classList.add('editing');
                div.focus();

                // Allow user to change color via picker while editing
                const colorUpdateHandler = (e) => {
                    div.style.color = e.target.value;
                };
                
                // Allow user to toggle bold
                const boldToggleHandler = () => {
                    if (div.dataset.isBold === "true") {
                        div.style.fontWeight = 'normal';
                        div.dataset.isBold = "false";
                        boldToggleBtn.classList.remove('active');
                    } else {
                        div.style.fontWeight = 'bold';
                        div.dataset.isBold = "true";
                        boldToggleBtn.classList.add('active');
                    }
                    div.focus();
                };

                colorPicker.addEventListener('input', colorUpdateHandler);
                boldToggleBtn.addEventListener('click', boldToggleHandler);

                // When done editing
                const finishEdit = () => {
                    div.contentEditable = false;
                    div.classList.remove('editing');
                    colorPicker.removeEventListener('input', colorUpdateHandler);
                    boldToggleBtn.removeEventListener('click', boldToggleHandler);
                    if (div.textContent !== div.dataset.origStr) {
                        div.classList.add('edited');
                    } else {
                        div.style.color = ''; // revert to transparent if unchanged
                        div.style.backgroundColor = 'transparent';
                    }
                };

                div.addEventListener('blur', finishEdit, { once: true });
            });

            textLayer.appendChild(div);
        });

        pageContainer.appendChild(canvas);
        pageContainer.appendChild(editorLayer);
        pageContainer.appendChild(textLayer); // Add text layer on top
        pdfViewer.appendChild(pageContainer);

        const renderContext = {
            canvasContext: context,
            viewport: viewport
        };
        await page.render(renderContext).promise;

        setupEditorInteractions(editorLayer, drawingCanvas);
    }

    function setupEditorInteractions(editorLayer, drawingCanvas) {
        const ctx = drawingCanvas.getContext('2d');
        let isDrawing = false;
        let lastX = 0;
        let lastY = 0;

        // Drawing events
        drawingCanvas.addEventListener('mousedown', (e) => {
            if (activeTool === 'draw' || activeTool === 'highlight' || activeTool === 'eraser') {
                isDrawing = true;
                const rect = drawingCanvas.getBoundingClientRect();
                lastX = e.clientX - rect.left;
                lastY = e.clientY - rect.top;
            }
        });

        drawingCanvas.addEventListener('mousemove', (e) => {
            if (!isDrawing) return;
            const rect = drawingCanvas.getBoundingClientRect();
            const currentX = e.clientX - rect.left;
            const currentY = e.clientY - rect.top;

            ctx.beginPath();
            if (activeTool === 'highlight') {
                ctx.globalAlpha = 0.4;
                ctx.strokeStyle = colorPicker.value; // Use picker color for highlight
                ctx.lineWidth = 16 * currentZoom;
            } else if (activeTool === 'eraser') {
                ctx.globalAlpha = 1.0;
                ctx.strokeStyle = '#ffffff';
                ctx.lineWidth = 24 * currentZoom;
            } else {
                ctx.globalAlpha = 1.0;
                ctx.strokeStyle = colorPicker.value; // Use picker color for drawing
                ctx.lineWidth = 2 * currentZoom;
            }
            ctx.lineJoin = 'round';
            ctx.lineCap = 'round';
            ctx.moveTo(lastX, lastY);
            ctx.lineTo(currentX, currentY);
            ctx.stroke();

            lastX = currentX;
            lastY = currentY;
        });

        drawingCanvas.addEventListener('mouseup', () => isDrawing = false);
        drawingCanvas.addEventListener('mouseout', () => isDrawing = false);

        // Text tool events
        editorLayer.addEventListener('click', (e) => {
            if (activeTool === 'text' && e.target === editorLayer) {
                const rect = editorLayer.getBoundingClientRect();
                const x = e.clientX - rect.left;
                const y = e.clientY - rect.top;

                const textInput = document.createElement('div');
                textInput.contentEditable = true;
                textInput.className = 'text-annotation';
                textInput.style.left = `${x}px`;
                textInput.style.top = `${y}px`;
                textInput.style.fontSize = `${16 * currentZoom}px`;
                textInput.style.color = colorPicker.value; // Use picker color!

                textInput.dataset.originalX = x / currentZoom;
                textInput.dataset.originalY = y / currentZoom;
                textInput.dataset.originalFontSize = 16;

                editorLayer.appendChild(textInput);
                textInput.focus();

                document.querySelector('[data-tool="select"]').click();
            }
        });

        editorLayer.addEventListener('mousedown', (e) => {
            if (activeTool === 'select' && e.target.classList.contains('text-annotation')) {
                let isDragging = true;
                const textNode = e.target;
                const offsetX = e.clientX - textNode.getBoundingClientRect().left;
                const offsetY = e.clientY - textNode.getBoundingClientRect().top;

                const moveHandler = (moveEvent) => {
                    if (!isDragging) return;
                    const rect = editorLayer.getBoundingClientRect();
                    const newX = moveEvent.clientX - rect.left - offsetX;
                    const newY = moveEvent.clientY - rect.top - offsetY;

                    textNode.style.left = `${newX}px`;
                    textNode.style.top = `${newY}px`;

                    textNode.dataset.originalX = newX / currentZoom;
                    textNode.dataset.originalY = newY / currentZoom;
                };

                const upHandler = () => {
                    isDragging = false;
                    window.removeEventListener('mousemove', moveHandler);
                    window.removeEventListener('mouseup', upHandler);
                };

                window.addEventListener('mousemove', moveHandler);
                window.addEventListener('mouseup', upHandler);
            }
        });
    }

    async function renderThumbnail(pageNum) {
        const page = await currentPdf.getPage(pageNum);
        const viewport = page.getViewport({ scale: 0.2 });

        const thumbWrapper = document.createElement('div');
        thumbWrapper.className = 'thumbnail-wrapper';
        if (pageNum === 1) thumbWrapper.classList.add('active');

        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d');
        canvas.height = viewport.height;
        canvas.width = viewport.width;

        const pageNumText = document.createElement('span');
        pageNumText.className = 'page-num';
        pageNumText.textContent = pageNum;

        thumbWrapper.appendChild(canvas);
        thumbWrapper.appendChild(pageNumText);

        thumbWrapper.addEventListener('click', () => {
            document.querySelectorAll('.thumbnail-wrapper').forEach(w => w.classList.remove('active'));
            thumbWrapper.classList.add('active');

            const targetPage = document.getElementById(`page-${pageNum}`);
            if (targetPage) {
                targetPage.scrollIntoView({ behavior: 'smooth' });
            }
        });

        thumbnailsContainer.appendChild(thumbWrapper);

        const renderContext = {
            canvasContext: context,
            viewport: viewport
        };
        await page.render(renderContext).promise;
    }

    let cssZoom = 1;
    
    function updateZoom(newZoom) {
        cssZoom = Math.max(0.4, Math.min(newZoom, 3.0));
        zoomLevelText.textContent = Math.round(cssZoom * 100) + '%';
        document.querySelectorAll('.page-container').forEach(p => {
            p.style.transform = `scale(${cssZoom})`;
            p.style.transformOrigin = 'top center';
            p.style.marginBottom = `${(cssZoom - 1) * p.offsetHeight + 20}px`;
        });
    }

    zoomInBtn.addEventListener('click', () => updateZoom(cssZoom + 0.2));
    zoomOutBtn.addEventListener('click', () => updateZoom(cssZoom - 0.2));

    // Ctrl + Mouse Wheel Zoom in the canvas container
    const canvasWrapper = document.getElementById('canvas-wrapper');
    if (canvasWrapper) {
        canvasWrapper.addEventListener('wheel', (e) => {
            if (e.ctrlKey) {
                e.preventDefault(); // Prevent default browser zoom
                if (e.deltaY < 0) {
                    updateZoom(cssZoom + 0.1); // Zoom in
                } else if (e.deltaY > 0) {
                    updateZoom(cssZoom - 0.1); // Zoom out
                }
            }
        }, { passive: false });
    }

    // Helper to parse CSS color back to PDFLib RGB
    function parseRgbColor(cssColor) {
        let r = 0, g = 0, b = 0;
        if (!cssColor) return { r, g, b };

        // Handle Hex
        if (cssColor.startsWith('#')) {
            const hex = cssColor.replace('#', '');
            if (hex.length === 3) {
                r = parseInt(hex[0] + hex[0], 16) / 255;
                g = parseInt(hex[1] + hex[1], 16) / 255;
                b = parseInt(hex[2] + hex[2], 16) / 255;
            } else if (hex.length === 6) {
                r = parseInt(hex.substring(0, 2), 16) / 255;
                g = parseInt(hex.substring(2, 4), 16) / 255;
                b = parseInt(hex.substring(4, 6), 16) / 255;
            }
            return { r, g, b };
        }

        // Handle RGB/RGBA
        const match = cssColor.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/);
        if (match) {
            r = parseInt(match[1]) / 255;
            g = parseInt(match[2]) / 255;
            b = parseInt(match[3]) / 255;
        }
        return { r, g, b };
    }

    // --- PDF EXPORT LOGIC ---
    downloadBtn.addEventListener('click', async () => {
        if (!originalPdfBytes) return;

        try {
            document.activeElement?.blur();
            downloadBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Exporting...';
            downloadBtn.disabled = true;

            const pdfDoc = await PDFLib.PDFDocument.load(originalPdfBytes);
            const helveticaFont = await pdfDoc.embedFont(PDFLib.StandardFonts.Helvetica);
            const helveticaBoldFont = await pdfDoc.embedFont(PDFLib.StandardFonts.HelveticaBold);
            const pages = pdfDoc.getPages();

            const pageContainers = document.querySelectorAll('.page-container');

            for (let i = 0; i < pageContainers.length; i++) {
                const container = pageContainers[i];
                const pageNum = parseInt(container.dataset.pageNum);
                const pdfPage = pages[pageNum - 1];
                const { width, height } = pdfPage.getSize();

                const editorLayer = container.querySelector('.editor-layer');
                const textSelectionLayer = container.querySelector('.text-selection-layer');
                const drawingCanvas = container.querySelector('.drawing-canvas');

                // Embed drawings
                if (drawingCanvas) {
                    const dataUrl = drawingCanvas.toDataURL('image/png');
                    if (dataUrl.length > 50) {
                        const pngImage = await pdfDoc.embedPng(dataUrl);
                        pdfPage.drawImage(pngImage, {
                            x: 0,
                            y: 0,
                            width: width,
                            height: height,
                        });
                    }
                }

                // Helper to fix PDF-lib encoding crash
                const sanitizeWinAnsi = (str) => {
                    return str
                        .replace(/[\u2018\u2019]/g, "'") // smart quotes
                        .replace(/[\u201C\u201D]/g, '"') // smart quotes
                        .replace(/[\u2013\u2014]/g, "-") // dashes
                        .replace(/[\u2026]/g, "...")     // ellipsis
                        .replace(/[^\x00-\xFF]/g, "");   // remove all other non-latin1
                };

                // Apply SMART EDITED TEXT
                if (textSelectionLayer) {
                    const editedItems = textSelectionLayer.querySelectorAll('.pdf-text-item.edited');
                    editedItems.forEach(item => {
                        const origX = parseFloat(item.dataset.origX);
                        const origY = parseFloat(item.dataset.origY);
                        const origFontSize = parseFloat(item.dataset.origFontSize);
                        const origWidth = parseFloat(item.dataset.origWidth);

                        // Parse the color the user actually applied from the picker!
                        const { r, g, b } = parseRgbColor(item.style.color);
                        
                        // Parse background color for whiteout
                        const bgR = parseInt(item.dataset.bgR || 255) / 255;
                        const bgG = parseInt(item.dataset.bgG || 255) / 255;
                        const bgB = parseInt(item.dataset.bgB || 255) / 255;

                        // 1. Draw a whiteout rectangle to hide the original text
                        pdfPage.drawRectangle({
                            x: origX,
                            y: origY - (origFontSize * 0.2), // Adjust for descent
                            width: origWidth,
                            height: origFontSize * 1.2,
                            color: PDFLib.rgb(bgR, bgG, bgB),
                        });

                        // Draw the new text
                        const newText = item.textContent || item.innerText;
                        if (newText && newText.trim() !== '') {
                            const safeText = sanitizeWinAnsi(newText);
                            
                            // Detect if text is marked as bold
                            const isBold = item.dataset.isBold === "true";
                            const selectedFont = isBold ? helveticaBoldFont : helveticaFont;

                            pdfPage.drawText(safeText, {
                                x: origX,
                                y: origY,
                                size: origFontSize,
                                font: selectedFont,
                                color: PDFLib.rgb(r, g, b),
                            });
                        }
                    });
                }

                // Add NEW text annotations (added via Add Text tool)
                if (editorLayer) {
                    const textNodes = editorLayer.querySelectorAll('.text-annotation');
                    textNodes.forEach(node => {
                        const textContent = node.innerText || node.textContent;
                        if (!textContent.trim()) return;

                        const originalX = parseFloat(node.dataset.originalX);
                        const originalY = parseFloat(node.dataset.originalY);
                        const originalFontSize = parseFloat(node.dataset.originalFontSize);

                        const { r, g, b } = parseRgbColor(node.style.color);

                        const scaleX = width / (container.offsetWidth / currentZoom);
                        const scaleY = height / (container.offsetHeight / currentZoom);

                        const pdfX = originalX * scaleX;
                        const pdfY = height - (originalY * scaleY) - (originalFontSize * scaleY);

                        const safeText = sanitizeWinAnsi(textContent);
                        pdfPage.drawText(safeText, {
                            x: pdfX,
                            y: pdfY,
                            size: originalFontSize * scaleY,
                            font: helveticaFont,
                            color: PDFLib.rgb(r, g, b),
                        });
                    });
                }
            }

            const pdfBytes = await pdfDoc.save();
            const blob = new Blob([pdfBytes], { type: 'application/pdf' });
            const url = URL.createObjectURL(blob);

            const link = document.createElement('a');
            link.href = url;
            link.download = `edited_${docTitle.textContent}`;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            URL.revokeObjectURL(url);

            downloadBtn.innerHTML = '<i class="fa-solid fa-download"></i> Export PDF';
            downloadBtn.disabled = false;

        } catch (error) {
            console.error("Export Error:", error);
            alert("Export Error: " + error.message);
            downloadBtn.innerHTML = '<i class="fa-solid fa-download"></i> Export PDF';
            downloadBtn.disabled = false;
        }
    });
});
