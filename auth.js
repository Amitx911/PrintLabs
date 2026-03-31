/**
 * PrintLabs Auth Module
 * Handles login/signup modal, session state, and header UI updates.
 */
class PrintLabsAuth {
    constructor() {
        this.currentUser = null;
        this.modal = null;
        this.onSuccessCallback = null;
        document.addEventListener('DOMContentLoaded', () => this.init());
    }

    async init() {
        await this.checkSession();
        this.updateHeaderUI();

        // Check for any pending toast messages from previous page (e.g., logout)
        const toastMsg = sessionStorage.getItem('authToast');
        if (toastMsg) {
            window.showAuthToast(toastMsg, 'success');
            sessionStorage.removeItem('authToast');
        }
    }

    // --- Session ---
    async checkSession() {
        try {
            const res = await fetch('/api/auth/me', { credentials: 'same-origin' });
            const data = await res.json();
            if (data.loggedIn) {
                this.currentUser = data.user;
            } else {
                this.currentUser = null;
            }
        } catch (e) {
            this.currentUser = null;
        }
        return this.currentUser;
    }

    isLoggedIn() {
        return !!this.currentUser;
    }

    // --- Header UI ---
    updateHeaderUI() {
        // Remove any existing auth UI
        document.querySelectorAll('.auth-header-controls').forEach(el => el.remove());

        const header = document.querySelector('.app-header');
        if (!header) return;

        const controls = document.createElement('div');
        controls.className = 'auth-header-controls';

        if (this.currentUser) {
            controls.innerHTML = `
                <div class="auth-dropdown">
                    <button class="btn btn-outline auth-profile-btn" onclick="document.getElementById('auth-dropdown-menu').classList.toggle('show'); event.stopPropagation();">
                        <i class="fa-solid fa-circle-user"></i> Profile <i class="fa-solid fa-chevron-down" style="font-size: 0.75em"></i>
                    </button>
                    <div class="auth-dropdown-menu" id="auth-dropdown-menu">
                        <a href="profile.html"><i class="fa-solid fa-user"></i> Profile</a>
                        <a href="orders.html"><i class="fa-solid fa-box"></i> Orders</a>
                        <a href="#" class="logout-link" onclick="event.preventDefault(); auth.logout()"><i class="fa-solid fa-right-from-bracket"></i> Log out</a>
                    </div>
                </div>
            `;
            
            // Add document listener to close dropdown when clicking outside
            if (!this._dropdownListenerAdded) {
                document.addEventListener('click', (e) => {
                    const dropdown = document.getElementById('auth-dropdown-menu');
                    if (dropdown && dropdown.classList.contains('show')) {
                        dropdown.classList.remove('show');
                    }
                });
                this._dropdownListenerAdded = true;
            }
        } else {
            controls.innerHTML = `
                <button class="btn btn-small btn-outline auth-login-btn" onclick="auth.showLoginModal()">
                    <i class="fa-solid fa-right-to-bracket"></i> Login
                </button>
            `;
        }

        header.appendChild(controls);
    }

    // --- Login / Signup ---
    async login(email, password) {
        const res = await fetch('/api/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({ email, password })
        });
        
        // Prevent "Unexpected token <" HTML parsing crashes if Nginx fails
        const contentType = res.headers.get('content-type');
        if (!contentType || !contentType.includes('application/json')) {
            throw new Error('Server connection error. Ensure the backend API is properly routed.');
        }

        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Login failed');
        this.currentUser = data.user;
        this.updateHeaderUI();
        return data.user;
    }

    async signup(email, password) {
        const res = await fetch('/api/auth/signup', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({ email, password })
        });
        
        const contentType = res.headers.get('content-type');
        if (!contentType || !contentType.includes('application/json')) {
            throw new Error('Server connection error. Ensure the backend API is properly routed.');
        }

        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Signup failed');
        this.currentUser = data.user;
        this.updateHeaderUI();
        return data.user;
    }

    async logout() {
        try {
            await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
        } catch (e) {}
        this.currentUser = null;
        
        sessionStorage.setItem('authToast', 'Successfully logged out');
        // Redirect to index page upon logout
        window.location.href = 'index.html';
    }

    // --- Modal ---
    showLoginModal(message, onSuccess) {
        this.onSuccessCallback = onSuccess || null;

        // Don't create duplicate
        if (this.modal) this.modal.remove();

        const overlay = document.createElement('div');
        overlay.className = 'auth-modal-overlay';
        overlay.id = 'auth-modal-overlay';

        overlay.innerHTML = `
            <div class="auth-modal" onclick="event.stopPropagation()">
                <button class="auth-modal-close" onclick="auth.closeModal()">
                    <i class="fa-solid fa-xmark"></i>
                </button>
                
                <div class="auth-modal-header">
                    <div class="auth-modal-icon">
                        <i class="fa-solid fa-lock"></i>
                    </div>
                    <h2 class="auth-modal-title">Welcome to PrintLabs</h2>
                    ${message ? `<p class="auth-modal-message">${message}</p>` : ''}
                </div>

                <div class="auth-tabs">
                    <button class="auth-tab active" data-tab="login" onclick="auth.switchTab('login')">Login</button>
                    <button class="auth-tab" data-tab="signup" onclick="auth.switchTab('signup')">Sign Up</button>
                </div>

                <form class="auth-form" id="auth-form" onsubmit="auth.handleFormSubmit(event)">
                    <div class="auth-error" id="auth-error" style="display:none;"></div>

                    <div class="auth-field">
                        <label for="auth-email"><i class="fa-solid fa-envelope"></i> Email</label>
                        <input type="email" id="auth-email" placeholder="you@example.com" required autocomplete="email">
                    </div>

                    <div class="auth-field">
                        <label for="auth-password"><i class="fa-solid fa-key"></i> Password</label>
                        <input type="password" id="auth-password" placeholder="••••••••" required minlength="6" autocomplete="current-password">
                    </div>

                    <button type="submit" class="btn btn-primary btn-full auth-submit-btn" id="auth-submit-btn">
                        Login <i class="fa-solid fa-arrow-right"></i>
                    </button>
                </form>
            </div>
        `;

        // Close on overlay click
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) this.closeModal();
        });

        document.body.appendChild(overlay);
        this.modal = overlay;

        // Animate in
        requestAnimationFrame(() => {
            overlay.classList.add('visible');
        });

        // Focus email
        setTimeout(() => {
            const emailInput = document.getElementById('auth-email');
            if (emailInput) emailInput.focus();
        }, 300);
    }

    closeModal() {
        if (this.modal) {
            this.modal.classList.remove('visible');
            setTimeout(() => {
                if (this.modal) {
                    this.modal.remove();
                    this.modal = null;
                }
            }, 300);
        }
    }

    switchTab(tab) {
        document.querySelectorAll('.auth-tab').forEach(t => t.classList.remove('active'));
        document.querySelector(`.auth-tab[data-tab="${tab}"]`).classList.add('active');

        const btn = document.getElementById('auth-submit-btn');
        if (tab === 'signup') {
            btn.innerHTML = 'Create Account <i class="fa-solid fa-arrow-right"></i>';
        } else {
            btn.innerHTML = 'Login <i class="fa-solid fa-arrow-right"></i>';
        }

        // Clear errors
        const errEl = document.getElementById('auth-error');
        if (errEl) errEl.style.display = 'none';
    }

    async handleFormSubmit(e) {
        e.preventDefault();
        const email = document.getElementById('auth-email').value;
        const password = document.getElementById('auth-password').value;
        const isSignup = document.querySelector('.auth-tab.active').dataset.tab === 'signup';
        const errEl = document.getElementById('auth-error');
        const btn = document.getElementById('auth-submit-btn');

        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Please wait...';
        errEl.style.display = 'none';

        try {
            if (isSignup) {
                await this.signup(email, password);
            } else {
                await this.login(email, password);
            }

            // Success
            this.closeModal();
            window.showAuthToast(isSignup ? 'Successfully signed up' : 'Successfully logged in', 'success');
            
            if (this.currentUser && this.currentUser.role === 'admin') {
                window.location.href = 'admin-dashboard.html';
                return;
            }

            if (this.onSuccessCallback) {
                this.onSuccessCallback(this.currentUser);
            }
        } catch (err) {
            errEl.textContent = err.message;
            errEl.style.display = 'block';
            btn.disabled = false;
            btn.innerHTML = isSignup
                ? 'Create Account <i class="fa-solid fa-arrow-right"></i>'
                : 'Login <i class="fa-solid fa-arrow-right"></i>';
        }
    }
}

// Global Toast Helper
window.showAuthToast = function(message, type = 'success') {
    const toast = document.createElement('div');
    toast.className = `auth-toast auth-toast-${type}`;
    toast.innerHTML = `
        <i class="fa-solid ${type === 'success' ? 'fa-check-circle' : 'fa-circle-exclamation'}"></i>
        <span>${message}</span>
    `;
    
    document.body.appendChild(toast);
    
    // Animate in
    requestAnimationFrame(() => {
        setTimeout(() => toast.classList.add('show'), 10);
    });
    
    // Remove after 3s
    setTimeout(() => {
        toast.classList.remove('show');
        setTimeout(() => toast.remove(), 300);
    }, 3000);
};

// Global instance
window.auth = new PrintLabsAuth();
