const containersList = [
    {
        id: 'black_pouch',
        name: 'Black Pouch',
        image: '/assets/packaging/black-pouch.png'
    },
    {
        id: 'glass_jar',
        name: 'Glass Jar',
        image: '/assets/jars/glass-jar.jpg'
    },
    {
        id: 'clear_bottle',
        name: 'Clear Bottle',
        image: '/assets/bottles/clear-bottle.jpg'
    },
    {
        id: 'kraft_pouch',
        name: 'Cardboard Box',
        image: '/assets/boxes/kraft-pouch.png'
    }
];

class App {
    constructor() {
        this.selectedContainer = null;
        this.canvas = null;
        this.textObjects = {};

        // Template System Data
        this.templateDebounceTimeout = null;
        this.offscreenCanvas = null;
        this.templateInputs = { brand: '', tagline: '', logoUrl: null };
        this.designTemplates = window.DesignTemplates || {};

        const savedContainer = sessionStorage.getItem('PrintLabs_selected_container');
        if (savedContainer) {
            try {
                this.selectedContainer = JSON.parse(savedContainer);
            } catch (e) { }
        }

        // Wait for DOM
        document.addEventListener('DOMContentLoaded', () => this.init());
    }

    init() {
        const path = window.location.pathname;

        if (path.includes('choose.html')) {
            this.renderContainerOptions();
        } else if (path.includes('designs.html')) {
            if (!this.selectedContainer) {
                window.location.href = 'choose.html';
                return;
            }
            this.initGenerations();
        } else if (path.includes('design.html')) {
            if (!this.selectedContainer) {
                window.location.href = 'choose.html';
                return;
            }
            this.setupInputForm();
        } else if (path.includes('preview.html')) {
            this.loadPreviewImage();
        }
    }

    setupInputForm() {
        const logoUploadEl = document.getElementById('form-logo-upload');
        if (logoUploadEl) {
            logoUploadEl.addEventListener('change', async (e) => {
                const file = e.target.files[0];
                if (!file) return;

                const uploadLabel = document.querySelector('label[for="form-logo-upload"]');
                const originalHTML = uploadLabel ? uploadLabel.innerHTML : '';

                if (uploadLabel) {
                    uploadLabel.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Uploading... Please wait ⏳';
                    uploadLabel.style.pointerEvents = 'none';
                    uploadLabel.style.opacity = '0.7';
                }

                const formData = new FormData();
                formData.append('logo', file);

                try {
                    const response = await fetch('/upload-logo', { method: 'POST', body: formData });
                    const data = await response.json();
                    if (data.success) {
                        this.templateInputs.logoUrl = data.url;
                        const preview = document.getElementById('form-logo-preview');
                        if (preview) {
                            preview.src = data.url;
                            preview.style.display = 'block';
                        }
                    }
                } catch (error) {
                    console.error('Failed to upload logo:', error);
                    alert("Error uploading logo to server.");
                } finally {
                    if (uploadLabel && originalHTML) {
                        uploadLabel.innerHTML = originalHTML;
                        uploadLabel.style.pointerEvents = 'auto';
                        uploadLabel.style.opacity = '1';
                    }
                    e.target.value = ''; // Reset input so same file can be uploaded again if needed
                }
            });
        }
    }

    submitBrandingForm() {
        const brand = document.getElementById('form-brand-name') ? document.getElementById('form-brand-name').value : '';
        const tagline = document.getElementById('form-tagline') ? document.getElementById('form-tagline').value : '';
        this.templateInputs.brand = brand;
        this.templateInputs.tagline = tagline;

        sessionStorage.setItem('PrintLabs_inputs', JSON.stringify(this.templateInputs));
        window.location.href = 'designs.html';
    }

    initGenerations() {
        const savedInputs = sessionStorage.getItem('PrintLabs_inputs');
        if (savedInputs) {
            try { this.templateInputs = JSON.parse(savedInputs); } catch (e) { }
        }

        const grid = document.getElementById('full-template-grid');
        const status = document.getElementById('generation-status');
        if (!grid) return;

        const containerTemplates = this.designTemplates[this.selectedContainer.id] || Object.values(this.designTemplates)[0] || [];

        let promises = containerTemplates.map(template => {
            return this.renderSingleTemplate(template);
        });

        Promise.all(promises).then(results => {
            grid.innerHTML = '';
            results.forEach((dataUrl, index) => {
                // Return gracefully if template export failed (cross-origin etc)
                if (!dataUrl) return;

                const template = containerTemplates[index];

                const card = document.createElement('div');
                card.className = 'container-card';
                card.style.cursor = 'pointer';
                card.onclick = () => this.selectFinalDesign(template, dataUrl);

                const img = document.createElement('img');
                img.src = dataUrl;
                img.alt = template.name;

                const title = document.createElement('h3');
                title.innerText = template.name;

                card.appendChild(img);
                card.appendChild(title);
                grid.appendChild(card);
            });
            if (status) status.innerText = "Select your favorite layout from the options below:";
        });
    }

    selectFinalDesign(template, dataUrl) {
        sessionStorage.setItem('PrintLabs_final_design', dataUrl);
        window.location.href = 'preview.html';
    }

    proceedToDesign() {
        if (!this.selectedContainer) {
            alert('Please select a container first!');
            return;
        }
        sessionStorage.setItem('PrintLabs_selected_container', JSON.stringify(this.selectedContainer));
        window.location.href = 'design.html';
    }

    renderContainerOptions() {
        const grid = document.querySelector('.container-grid');
        grid.innerHTML = '';

        containersList.forEach(item => {
            const card = document.createElement('div');
            card.className = 'container-card';
            card.dataset.id = item.id;
            card.innerHTML = `
                <img src="${item.image}" alt="${item.name}" crossorigin="anonymous">
                <h3>${item.name}</h3>
            `;

            card.addEventListener('click', () => {
                document.querySelectorAll('.container-card').forEach(c => c.classList.remove('selected'));
                card.classList.add('selected');
                this.selectedContainer = item;
                document.getElementById('btn-next-design').disabled = false;
            });

            grid.appendChild(card);
        });
    }

    initCanvas() {
        this.canvas = new fabric.Canvas('design-canvas', {
            preserveObjectStacking: true,
            selection: true,
            backgroundColor: '#ffffff'
        });

        // Handle object selection changes to show tools
        this.canvas.on('selection:created', (e) => this.onObjectSelected(e));
        this.canvas.on('selection:updated', (e) => this.onObjectSelected(e));
        this.canvas.on('selection:cleared', () => {
            document.getElementById('editor-tools').style.display = 'none';
        });

        // Responsive handling (resize canvas to fit container)
        this.resizeCanvas();
        window.addEventListener('resize', () => this.resizeCanvas());
    }

    resizeCanvas() {
        const wrap = document.querySelector('.canvas-container-wrap');
        if (!wrap) return;

        // Set an optimal dimension for editing based on wrapper
        const paddedWidth = wrap.clientWidth - 40;
        const width = Math.min(paddedWidth, 500);
        const height = Math.min(wrap.clientHeight - 40, 600);

        if (this.canvas && width > 0 && height > 0) {
            this.canvas.setDimensions({ width, height });
            // re-center background
            this.loadContainerIntoCanvas();
        }
    }

    loadContainerIntoCanvas() {
        if (!this.selectedContainer || !this.canvas) return;

        // Clear all except background if needed, here we just clear all
        this.canvas.clear();
        this.canvas.backgroundColor = '#ffffff';

        fabric.Image.fromURL(this.selectedContainer.image, (img) => {
            // Scale and center the background image to fit canvas while maintaining aspect ratio
            const scale = Math.min(
                this.canvas.width / img.width,
                this.canvas.height / img.height
            ) * 0.9;

            img.set({
                originX: 'center',
                originY: 'center',
                left: this.canvas.width / 2,
                top: this.canvas.height / 2,
                scaleX: scale,
                scaleY: scale,
                selectable: false,
                evented: false,
                crossOrigin: 'anonymous'
            });

            this.canvas.add(img);
            img.sendToBack(); // ensure it is behind any text

            // Re-render
            this.canvas.renderAll();
        }, { crossOrigin: 'anonymous' });
    }

    updateLiveText(type, val) {
        if (!this.canvas) return;

        if (!this.textObjects) this.textObjects = {};

        const textStr = val;
        let textObj = this.textObjects[type];

        if (!textStr) {
            if (textObj) {
                this.canvas.remove(textObj);
                this.textObjects[type] = null;
            }
            return;
        }

        if (!textObj) {
            const fontSize = type === 'brand' ? 42 : 18;
            const fontFamily = type === 'brand' ? 'Outfit' : 'Inter';
            const fontWeight = type === 'brand' ? 800 : 400;

            textObj = new fabric.IText(textStr, {
                left: this.canvas.width / 2,
                top: this.canvas.height / 2 + (type === 'tagline' ? 60 : -60),
                fontFamily: fontFamily,
                fontSize: fontSize,
                fontWeight: fontWeight,
                fill: '#0f172a',
                originX: 'center',
                originY: 'center',
                transparentCorners: false,
                cornerColor: '#4f46e5',
                cornerStyle: 'circle'
            });

            this.canvas.add(textObj);
            this.textObjects[type] = textObj;
            textObj.bringToFront();
        } else {
            textObj.set({ text: textStr });
        }

        this.canvas.requestRenderAll();

        if (this.canvas.getActiveObject() !== textObj) {
            this.canvas.setActiveObject(textObj);
        }

        // Sync to template state and trigger generation
        this.templateInputs[type] = textStr;
        this.triggerTemplateGeneration();
    }

    triggerTemplateGeneration() {
        const grid = document.getElementById('template-grid');
        const spinner = document.getElementById('template-spinner');
        if (!grid || !spinner) return;

        // Only run if we have at least brand name or logo
        if (!this.templateInputs.brand && !this.templateInputs.logoUrl) {
            grid.innerHTML = '<div class="template-loader">Type your brand details to generate templates</div>';
            return;
        }

        spinner.style.display = 'inline-block';
        clearTimeout(this.templateDebounceTimeout);

        this.templateDebounceTimeout = setTimeout(() => {
            this.generateAllTemplates();
        }, 600);
    }

    generateAllTemplates() {
        const grid = document.getElementById('template-grid');
        const spinner = document.getElementById('template-spinner');

        if (!this.selectedContainer) {
            spinner.style.display = 'none';
            return;
        }

        if (!this.offscreenCanvas) {
            const canvasEl = document.createElement('canvas');
            canvasEl.width = 500;
            canvasEl.height = 600;
            this.offscreenCanvas = new fabric.StaticCanvas(canvasEl);
        }

        let promises = this.designTemplates.map(template => {
            return this.renderSingleTemplate(template);
        });

        Promise.all(promises).then(results => {
            grid.innerHTML = '';
            results.forEach((dataUrl, index) => {
                const template = this.designTemplates[index];
                const div = document.createElement('div');
                div.className = 'template-item';
                div.onclick = (e) => this.applyTemplateToMainCanvas(template, e.currentTarget);

                const img = document.createElement('img');
                img.src = dataUrl;
                img.alt = template.name;

                div.appendChild(img);
                grid.appendChild(div);
            });
            spinner.style.display = 'none';
        });
    }

    renderSingleTemplate(template) {
        return new Promise((resolve) => {
            const canvasEl = document.createElement('canvas');
            canvasEl.width = 500;
            canvasEl.height = 500;
            const canvas = new fabric.StaticCanvas(canvasEl);
            canvas.backgroundColor = '#ffffff';

            const addBackground = () => {
                return new Promise(res => {
                    fabric.Image.fromURL(this.selectedContainer.image, (img) => {
                        if (img) {
                            const scaleRatio = Math.max(canvas.width / img.width, canvas.height / img.height);
                            img.scale(scaleRatio);
                            img.set({
                                left: canvas.width / 2,
                                top: canvas.height / 2,
                                originX: 'center', originY: 'center',
                            });
                            canvas.add(img);
                            img.sendToBack();
                        }
                        res();
                    }, { crossOrigin: 'anonymous' });
                });
            };

            const addLogo = () => {
                return new Promise(res => {
                    if (!this.templateInputs.logoUrl) return res();
                    fabric.Image.fromURL(this.templateInputs.logoUrl, (img) => {
                        if (img) {
                            img.scaleToWidth(150 * template.logo.scale);
                            img.set({
                                left: canvas.width / 2 + (template.logo.leftOffset || 0),
                                top: canvas.height / 2 + template.logo.topOffset,
                                originX: 'center', originY: 'center',
                                opacity: template.logo.opacity,
                                angle: template.logo.angle || 0,
                                skewX: template.logo.skewX || 0,
                                skewY: template.logo.skewY || 0
                            });
                            canvas.add(img);
                        }
                        res();
                    }, { crossOrigin: 'anonymous' });
                });
            };

            const addText = () => {
                if (this.templateInputs.brand) {
                    const brandObj = new fabric.IText(this.templateInputs.brand, {
                        left: canvas.width / 2 + (template.brand.leftOffset || 0),
                        top: canvas.height / 2 + template.brand.topOffset,
                        fontFamily: template.brand.fontFamily,
                        fontSize: template.brand.fontSize,
                        fontWeight: template.brand.fontWeight,
                        fontStyle: template.brand.fontStyle || 'normal',
                        fill: template.brand.fill,
                        originX: 'center', originY: 'center',
                        textAlign: 'center',
                        angle: template.brand.angle || 0,
                        skewX: template.brand.skewX || 0,
                        skewY: template.brand.skewY || 0
                    });
                    canvas.add(brandObj);
                }

                if (this.templateInputs.tagline) {
                    const tagObj = new fabric.IText(this.templateInputs.tagline, {
                        left: canvas.width / 2 + (template.tagline.leftOffset || 0),
                        top: canvas.height / 2 + template.tagline.topOffset,
                        fontFamily: template.tagline.fontFamily,
                        fontSize: template.tagline.fontSize,
                        fontWeight: template.tagline.fontWeight,
                        fontStyle: template.tagline.fontStyle || 'normal',
                        fill: template.tagline.fill,
                        originX: 'center', originY: 'center',
                        textAlign: 'center',
                        angle: template.tagline.angle || 0,
                        skewX: template.tagline.skewX || 0,
                        skewY: template.tagline.skewY || 0
                    });
                    canvas.add(tagObj);
                }
            };

            addBackground().then(() => {
                return addLogo();
            }).then(() => {
                addText();
                canvas.renderAll();
                try {
                    resolve(canvas.toDataURL({ format: 'png', quality: 0.8, multiplier: 0.5 }));
                } catch (err) {
                    console.error('Canvas export error in template', err);
                    resolve('');
                }
            });
        });
    }

    applyTemplateToMainCanvas(template, gridItemEl) {
        if (!this.canvas) return;

        document.querySelectorAll('.template-item').forEach(el => el.classList.remove('active'));
        if (gridItemEl) gridItemEl.classList.add('active');

        if (this.textObjects && this.textObjects.brand) {
            this.textObjects.brand.set({
                left: this.canvas.width / 2 + (template.brand.leftOffset || 0),
                top: this.canvas.height / 2 + template.brand.topOffset,
                fontFamily: template.brand.fontFamily,
                fontSize: template.brand.fontSize,
                fontWeight: template.brand.fontWeight,
                fontStyle: template.brand.fontStyle || 'normal',
                fill: template.brand.fill,
                angle: template.brand.angle || 0,
                skewX: template.brand.skewX || 0,
                skewY: template.brand.skewY || 0
            });
        }

        if (this.textObjects && this.textObjects.tagline) {
            this.textObjects.tagline.set({
                left: this.canvas.width / 2 + (template.tagline.leftOffset || 0),
                top: this.canvas.height / 2 + template.tagline.topOffset,
                fontFamily: template.tagline.fontFamily,
                fontSize: template.tagline.fontSize,
                fontWeight: template.tagline.fontWeight,
                fontStyle: template.tagline.fontStyle || 'normal',
                fill: template.tagline.fill,
                angle: template.tagline.angle || 0,
                skewX: template.tagline.skewX || 0,
                skewY: template.tagline.skewY || 0
            });
        }

        const objects = this.canvas.getObjects();
        objects.forEach(obj => {
            if (obj.isLogo) {
                obj.scaleToWidth(150 * template.logo.scale);
                obj.set({
                    left: this.canvas.width / 2 + (template.logo.leftOffset || 0),
                    top: this.canvas.height / 2 + template.logo.topOffset,
                    opacity: template.logo.opacity,
                    angle: template.logo.angle || 0,
                    skewX: template.logo.skewX || 0,
                    skewY: template.logo.skewY || 0
                });
            }
        });

        this.canvas.requestRenderAll();

        // Update UI panels to match new active settings
        const activeObj = this.canvas.getActiveObject();
        if (activeObj && activeObj.type === 'i-text') {
            document.getElementById('element-color').value = activeObj.fill || '#000000';
            document.getElementById('element-font').value = activeObj.fontFamily || 'Inter';
            document.getElementById('element-font-size').value = activeObj.fontSize || 42;

            const isBold = activeObj.fontWeight === 'bold' || activeObj.fontWeight === 700 || activeObj.fontWeight === 800;
            document.getElementById('btn-bold').classList.toggle('btn-primary', isBold);
            document.getElementById('btn-bold').classList.toggle('btn-outline', !isBold);

            const isItalic = activeObj.fontStyle === 'italic';
            document.getElementById('btn-italic').classList.toggle('btn-primary', isItalic);
            document.getElementById('btn-italic').classList.toggle('btn-outline', !isItalic);
        }
    }

    setupEventListeners() {
        // Logo Upload handling with backend proxy layer
        const logoUploadEl = document.getElementById('logo-upload');
        if (logoUploadEl) {
            logoUploadEl.addEventListener('change', async (e) => {
                const file = e.target.files[0];
                if (!file) return;

                const formData = new FormData();
                formData.append('logo', file);

                try {
                    const response = await fetch('/upload-logo', {
                        method: 'POST',
                        body: formData
                    });
                    const data = await response.json();

                    if (data.success) {
                        this.templateInputs.logoUrl = data.url;

                        if (this.canvas) {
                            // Render to live editor workspace if existing
                            fabric.Image.fromURL(data.url, (img) => {
                                if (img.width > 150) img.scaleToWidth(150);
                                img.set({
                                    left: this.canvas.width / 2,
                                    top: this.canvas.height / 2,
                                    originX: 'center', originY: 'center',
                                    isLogo: true
                                });
                                this.canvas.add(img);
                                img.bringToFront();
                                this.canvas.setActiveObject(img);
                            });
                        }
                    }
                } catch (error) {
                    console.error('Failed to upload logo:', error);
                    alert("Error uploading logo to server.");
                }
            });
        }

        // Live text inputs
        ['brand', 'tagline'].forEach(type => {
            const el = document.getElementById(`${type}-text-input`);
            if (el) {
                el.addEventListener('input', (e) => {
                    this.updateLiveText(type, e.target.value);
                });
            }
        });

        // Sync canvas text edits back to inputs
        if (this.canvas) {
            this.canvas.on('text:changed', (e) => {
                const obj = e.target;
                if (this.textObjects) {
                    if (obj === this.textObjects.brand) {
                        const el = document.getElementById('brand-text-input');
                        if (el) el.value = obj.text;
                    } else if (obj === this.textObjects.tagline) {
                        const el = document.getElementById('tagline-text-input');
                        if (el) el.value = obj.text;
                    }
                }
            });
        }

        // Editor tools
        document.getElementById('element-color').addEventListener('input', (e) => {
            const activeObj = this.canvas.getActiveObject();
            if (activeObj && activeObj.type === 'i-text') {
                activeObj.set('fill', e.target.value);
                this.canvas.renderAll();
            }
        });

        document.getElementById('element-font').addEventListener('change', (e) => {
            const activeObj = this.canvas.getActiveObject();
            if (activeObj && activeObj.type === 'i-text') {
                activeObj.set('fontFamily', e.target.value);
                this.canvas.renderAll();
            }
        });

        document.getElementById('element-font-size').addEventListener('input', (e) => {
            const activeObj = this.canvas.getActiveObject();
            if (activeObj && activeObj.type === 'i-text') {
                activeObj.set('fontSize', parseInt(e.target.value, 10) || 42);
                this.canvas.renderAll();
            }
        });

        document.getElementById('btn-bold').addEventListener('click', () => {
            const activeObj = this.canvas.getActiveObject();
            if (activeObj && activeObj.type === 'i-text') {
                const isBold = activeObj.fontWeight === 'bold' || activeObj.fontWeight === 700 || activeObj.fontWeight === 800;
                activeObj.set('fontWeight', isBold ? 'normal' : 'bold');

                document.getElementById('btn-bold').classList.toggle('btn-primary', !isBold);
                document.getElementById('btn-bold').classList.toggle('btn-outline', isBold);
                this.canvas.renderAll();
            }
        });

        document.getElementById('btn-italic').addEventListener('click', () => {
            const activeObj = this.canvas.getActiveObject();
            if (activeObj && activeObj.type === 'i-text') {
                const isItalic = activeObj.fontStyle === 'italic';
                activeObj.set('fontStyle', isItalic ? 'normal' : 'italic');

                document.getElementById('btn-italic').classList.toggle('btn-primary', !isItalic);
                document.getElementById('btn-italic').classList.toggle('btn-outline', isItalic);
                this.canvas.renderAll();
            }
        });
    }

    onObjectSelected(e) {
        const obj = e.selected[0];
        const editor = document.getElementById('editor-tools');
        const textTools = document.getElementById('text-tools');

        editor.style.display = 'block';

        if (obj.type === 'i-text') {
            textTools.style.display = 'flex';
            document.getElementById('element-color').value = obj.fill || '#000000';
            document.getElementById('element-font').value = obj.fontFamily || 'Inter';
            document.getElementById('element-font-size').value = obj.fontSize || 42;

            const isBold = obj.fontWeight === 'bold' || obj.fontWeight === 700 || obj.fontWeight === 800;
            document.getElementById('btn-bold').classList.toggle('btn-primary', isBold);
            document.getElementById('btn-bold').classList.toggle('btn-outline', !isBold);

            const isItalic = obj.fontStyle === 'italic';
            document.getElementById('btn-italic').classList.toggle('btn-primary', isItalic);
            document.getElementById('btn-italic').classList.toggle('btn-outline', !isItalic);
        } else {
            textTools.style.display = 'none';
        }
    }

    deleteSelected() {
        const activeObjs = this.canvas.getActiveObjects();
        if (activeObjs.length) {
            this.canvas.discardActiveObject();
            activeObjs.forEach(obj => {
                if (this.textObjects) {
                    Object.keys(this.textObjects).forEach(key => {
                        if (this.textObjects[key] === obj) {
                            this.textObjects[key] = null;
                            const el = document.getElementById(`${key}-text-input`);
                            if (el) el.value = '';
                        }
                    });
                }
                this.canvas.remove(obj);
            });
        }
    }

    loadPreviewImage() {
        const previewImg = document.getElementById('final-preview-image');
        const finalData = sessionStorage.getItem('PrintLabs_final_design');
        if (finalData && previewImg) {
            previewImg.src = finalData;
        }
    }

    downloadDesign() {
        const finalData = sessionStorage.getItem('PrintLabs_final_design');
        if (!finalData) return;

        const a = document.createElement('a');
        a.href = finalData;
        a.download = `PrintLabs-design-${Date.now()}.png`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
    }

    async saveDesignToServer() {
        const finalData = sessionStorage.getItem('PrintLabs_final_design');
        if (!finalData) return;

        try {
            const btn = document.getElementById('save-btn');
            if (btn) btn.innerText = "Saving...";

            const response = await fetch('/save-design', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ dataUrl: finalData })
            });
            const data = await response.json();
            if (data.success) {
                alert("Design successfully securely saved to /output/designs/!");
                if (btn) btn.innerText = "Saved to Disk!";
            }
        } catch (e) {
            console.error(e);
            alert("Error saving design. Is the Node server running?");
            const btn = document.getElementById('save-btn');
            if (btn) btn.innerText = "Save to Output Folder";
        }
    }

    saveDesignLocally() {
        try {
            const json = JSON.stringify(this.canvas.toJSON());
            localStorage.setItem(`PrintLabs_design_${this.selectedContainer.id}`, json);
            alert('Design saved locally!');
        } catch (e) {
            alert('Failed to save design: ' + e.message);
        }
    }

    orderDesign() {
        // Save design data to localStorage for preservation across login
        const finalData = sessionStorage.getItem('PrintLabs_final_design');
        if (!finalData) {
            alert('No design found. Please select a design first.');
            return;
        }
        localStorage.setItem('PrintLabs_pending_order_design', finalData);

        // Check if user is already logged in
        if (window.auth && window.auth.isLoggedIn()) {
            // Already logged in — go straight to order
            window.location.href = 'order.html';
        } else {
            // Not logged in — show the login modal
            window.auth.showLoginModal(
                'Login to place your order and save your design',
                () => {
                    // After successful login, redirect to order page
                    window.location.href = 'order.html';
                }
            );
        }
    }

    resetApp() {
        if (confirm('Are you sure you want to start over? All unsaved work will be lost.')) {
            sessionStorage.removeItem('PrintLabs_selected_container');
            sessionStorage.removeItem('PrintLabs_preview_data');
            window.location.href = 'index.html';
        }
    }
}

// Export as global so inline HTML handlers work
window.app = new App();
