require('dotenv').config();
const express = require('express');
const cors = require('cors');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcryptjs');
const session = require('express-session');
const db = require('./db');

const app = express();
const port = process.env.PORT || 3000;

// --- Middleware ---
app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '50mb' }));
app.use(session({
    secret: process.env.SESSION_SECRET || 'PrintLabs-secret-key-2026',
    resave: false,
    saveUninitialized: false,
    cookie: { maxAge: 24 * 60 * 60 * 1000 } // 24 hours
}));


// --- File upload for logos ---
const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        const dir = path.join(__dirname, 'uploads', 'logos');
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        cb(null, dir);
    },
    filename: function (req, file, cb) {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        cb(null, uniqueSuffix + path.extname(file.originalname));
    }
});
const upload = multer({ storage: storage });

// POST endpoint to handle logo uploads
app.post('/upload-logo', upload.single('logo'), (req, res) => {
    if (!req.file) {
        return res.status(400).json({ error: 'No file uploaded' });
    }
    const publicUrl = '/uploads/logos/' + req.file.filename;
    res.json({ success: true, url: publicUrl });
});

// POST endpoint to save the final design
app.post('/save-design', (req, res) => {
    const { dataUrl } = req.body;
    if (!dataUrl) {
        return res.status(400).json({ error: 'No data URL provided' });
    }
    
    const matches = dataUrl.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
    if (!matches || matches.length !== 3) {
        return res.status(400).json({ error: 'Invalid data URL' });
    }
    
    const imageBuffer = Buffer.from(matches[2], 'base64');
    const filename = `design-${Date.now()}.png`;
    const designDir = path.join(__dirname, 'output', 'designs');
    if (!fs.existsSync(designDir)) fs.mkdirSync(designDir, { recursive: true });
    const filepath = path.join(designDir, filename);
    
    fs.writeFile(filepath, imageBuffer, (err) => {
        if (err) {
            console.error('Error saving image:', err);
            return res.status(500).json({ error: 'Failed to save design' });
        }
        res.json({ success: true, filename: filename, url: '/output/designs/' + filename });
    });
});

// =============================================
// AUTH API ROUTES
// =============================================

// Sign up
app.post('/api/auth/signup', async (req, res) => {
    try {
        const { email, password } = req.body;
        if (!email || !password) {
            return res.status(400).json({ error: 'Email and password are required' });
        }
        if (password.length < 6) {
            return res.status(400).json({ error: 'Password must be at least 6 characters' });
        }

        const normalizedEmail = email.toLowerCase().trim();
        
        // Enforce "real world" email domains
        const allowedDomains = ['gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.in', 'hotmail.com', 'outlook.com', 'icloud.com', 'google.com'];
        const domain = normalizedEmail.split('@')[1];
        
        if (!domain || !allowedDomains.includes(domain)) {
            return res.status(400).json({ error: 'Please use a valid email provider (e.g., @gmail.com, @yahoo.com, @hotmail.com)' });
        }

        // Check if user already exists
        const [existing] = await db.query('SELECT id FROM users WHERE email = ?', [normalizedEmail]);
        if (existing.length > 0) {
            return res.status(409).json({ error: 'An account with this email already exists' });
        }

        // Hash password and insert
        const hashedPassword = await bcrypt.hash(password, 10);
        await db.query('INSERT INTO users (email, password, role) VALUES (?, ?, ?)', [normalizedEmail, hashedPassword, 'user']);

        req.session.user = { email: normalizedEmail, role: 'user' };
        res.json({ success: true, user: { email: normalizedEmail, role: 'user' } });
    } catch (err) {
        console.error('Signup error:', err);
        res.status(500).json({ error: 'Server error during signup' });
    }
});

// Login
app.post('/api/auth/login', async (req, res) => {
    try {
        const { email, password } = req.body;
        if (!email || !password) {
            return res.status(400).json({ error: 'Email and password are required' });
        }

        const normalizedEmail = email.toLowerCase().trim();

        // Find user by email
        const [rows] = await db.query('SELECT * FROM users WHERE email = ?', [normalizedEmail]);
        if (rows.length === 0) {
            return res.status(401).json({ error: 'Invalid email or password' });
        }

        const user = rows[0];
        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) {
            return res.status(401).json({ error: 'Invalid email or password' });
        }

        req.session.user = { email: normalizedEmail, role: user.role };
        res.json({ success: true, user: { email: normalizedEmail, role: user.role } });
    } catch (err) {
        console.error('Login error:', err);
        res.status(500).json({ error: 'Server error during login' });
    }
});

// Logout
app.post('/api/auth/logout', (req, res) => {
    req.session.destroy(() => {
        res.json({ success: true });
    });
});

// Check current session
app.get('/api/auth/me', (req, res) => {
    if (req.session && req.session.user) {
        res.json({ loggedIn: true, user: req.session.user });
    } else {
        res.json({ loggedIn: false });
    }
});

// =============================================
// ORDER API ROUTES
// =============================================

const Razorpay = require('razorpay');
const crypto = require('crypto');

const razorpay = new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID || 'rzp_test_SVW4cS0mEJJMX9',
    key_secret: process.env.RAZORPAY_KEY_SECRET || 'yU1fqutgBZ6VTZ3pinPLjcMA'
});

// Create a Razorpay Order and setup pending DB order
app.post('/api/payment/create-order', async (req, res) => {
    if (!req.session || !req.session.user) {
        return res.status(401).json({ error: 'You must be logged in to place an order' });
    }

    try {
        const { quantity, containerType, pricePerUnit, totalPrice, designDataUrl, fullName, phone, addressLine, city, state, pincode } = req.body;
        
        if (!quantity || !containerType || !fullName || !phone || !addressLine || !city || !state || !pincode) {
            return res.status(400).json({ error: 'All order and shipping details are required' });
        }

        // 1. Create order on Razorpay (amount in paise)
        const rpOrder = await razorpay.orders.create({
            amount: totalPrice * 100, // convert ₹ to paise
            currency: 'INR',
            receipt: 'rcpt_' + Date.now()
        });

        // 2. Save pending order to DB
        const customOrderId = 'ORD-' + Date.now();
        
        // Map frontend display name to database enum
        const productMap = {
            'Black Pouch': 'black_pouch',
            'Glass Jar': 'glass_jar',
            'Clear Bottle': 'clear_bottle',
            'Cardboard Box': 'cardboard_box'
        };
        const dbProductType = productMap[containerType] || containerType.toLowerCase().replace(' ', '_');

        await db.query(
            `INSERT INTO orders (
                order_id, user_email, quantity, product_type, price_per_unit, total_price, design_data_url, 
                full_name, phone, address_line, city, state, pincode, razorpay_order_id, payment_status, status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 'pending')`,
            [
                customOrderId, req.session.user.email, quantity, dbProductType, pricePerUnit, totalPrice, designDataUrl || null, 
                fullName, phone, addressLine, city, state, pincode, rpOrder.id
            ]
        );

        // 3. Send Razorpay order details to frontend to open popup
        res.json({ 
            success: true, 
            razorpayOrderId: rpOrder.id,
            amount: rpOrder.amount,
            keyId: process.env.RAZORPAY_KEY_ID || 'rzp_test_SVW4cS0mEJJMX9',
            customOrderId
        });

    } catch (err) {
        console.error('Create order error:', err);
        res.status(500).json({ error: 'Server error creating payment order' });
    }
});

// Verify payment signature and confirm order
app.post('/api/payment/verify', async (req, res) => {
    try {
        const { razorpay_order_id, razorpay_payment_id, razorpay_signature, customOrderId } = req.body;

        // Verify signature
        const shasum = crypto.createHmac('sha256', process.env.RAZORPAY_KEY_SECRET || 'yU1fqutgBZ6VTZ3pinPLjcMA');
        shasum.update(razorpay_order_id + '|' + razorpay_payment_id);
        const expectedSignature = shasum.digest('hex');

        if (expectedSignature !== razorpay_signature) {
            return res.status(400).json({ error: 'Invalid payment signature' });
        }

        // Signature is valid -> Update order status to paid
        await db.query(
            `UPDATE orders SET 
                payment_status = 'paid', 
                status = 'confirmed', 
                razorpay_payment_id = ? 
             WHERE razorpay_order_id = ?`,
            [razorpay_payment_id, razorpay_order_id]
        );

        // Fetch the updated order to return for the receipt
        const [rows] = await db.query('SELECT * FROM orders WHERE razorpay_order_id = ?', [razorpay_order_id]);
        
        if (rows.length === 0) {
            return res.status(404).json({ error: 'Order not found after payment' });
        }

        const dbOrder = rows[0];
        const orderInfo = {
            id: dbOrder.order_id,
            userEmail: dbOrder.user_email,
            quantity: dbOrder.quantity,
            containerType: dbOrder.product_type,
            pricePerUnit: dbOrder.price_per_unit,
            totalPrice: dbOrder.total_price,
            fullName: dbOrder.full_name,
            city: dbOrder.city,
            state: dbOrder.state,
            pincode: dbOrder.pincode,
            status: dbOrder.status,
            paymentId: dbOrder.razorpay_payment_id,
            createdAt: dbOrder.created_at
        };

        res.json({ success: true, order: orderInfo });

    } catch (err) {
        console.error('Verify payment error:', err);
        res.status(500).json({ error: 'Server error verifying payment' });
    }
});

// =============================================
// USER & PROFILE ROUTES
// =============================================

// Get user profile details
app.get('/api/auth/profile', async (req, res) => {
    if (!req.session || !req.session.user) {
        return res.status(401).json({ error: 'Not logged in' });
    }
    try {
        const [rows] = await db.query('SELECT email, created_at FROM users WHERE email = ?', [req.session.user.email]);
        if (rows.length === 0) {
            return res.status(404).json({ error: 'User not found' });
        }
        res.json({ success: true, profile: rows[0] });
    } catch (err) {
        console.error('Profile fetch error:', err);
        res.status(500).json({ error: 'Server error fetching profile' });
    }
});

// Get user's orders
app.get('/api/user/orders', async (req, res) => {
    if (!req.session || !req.session.user) {
        return res.status(401).json({ error: 'Not logged in' });
    }
    try {
        const [rows] = await db.query(
            'SELECT order_id, quantity, product_type as container_type, total_price, status, payment_status, created_at FROM orders WHERE user_email = ? ORDER BY created_at DESC', 
            [req.session.user.email]
        );
        res.json({ success: true, orders: rows });
    } catch (err) {
        console.error('Orders fetch error:', err);
        res.status(500).json({ error: 'Server error fetching orders' });
    }
});

// Serve the static frontend AFTER all API routes
app.use(express.static(path.join(__dirname, '/')));

// =============================================
// ADMIN API ROUTES
// =============================================

// Middleware to check admin role
function isAdmin(req, res, next) {
    if (req.session && req.session.user && req.session.user.role === 'admin') {
        next();
    } else {
        res.status(403).json({ error: 'Access denied: Admins only' });
    }
}

app.get('/api/admin/stats', isAdmin, async (req, res) => {
    try {
        // 1. Fetch all orders from current month
        const [orders] = await db.query(`
            SELECT quantity, product_type, total_price 
            FROM orders 
            WHERE MONTH(created_at) = MONTH(CURRENT_DATE()) 
              AND YEAR(created_at) = YEAR(CURRENT_DATE())
              AND (payment_status = 'paid' OR payment_status = 'pending')
        `);
        
        let totalOrders = orders.length;
        let totalRevenue = 0;
        let totalProductsSold = 0;
        
        const productMap = {
            'Black Pouch': 'black_pouch',
            'Glass Jar': 'glass_jar',
            'Clear Bottle': 'clear_bottle',
            'Cardboard Box': 'cardboard_box'
        };
        
        // Sum revenue and products
        const orderStatsByProduct = {};
        orders.forEach(order => {
            totalRevenue += parseFloat(order.total_price) || 0;
            totalProductsSold += order.quantity;
            
            const mappedId = productMap[order.product_type] || order.product_type;
            
            if (!orderStatsByProduct[mappedId]) {
                orderStatsByProduct[mappedId] = { ordered: 0, revenue: 0 };
            }
            orderStatsByProduct[mappedId].ordered += order.quantity;
            orderStatsByProduct[mappedId].revenue += parseFloat(order.total_price) || 0;
        });
        
        // 2. Fetch inventory
        const [inventoryRows] = await db.query('SELECT * FROM inventory');
        
        let lowStockCount = 0;
        const products = [];
        
        inventoryRows.forEach(inv => {
            const stats = orderStatsByProduct[inv.product_type] || { ordered: 0, revenue: 0 };
            const remaining_stock = inv.total_stock - stats.ordered;
            const isLow = remaining_stock < inv.low_stock_threshold;
            
            if (isLow) lowStockCount++;
            
            // Format name nicely
            const namePieces = inv.product_type.split('_').map(w => w.charAt(0).toUpperCase() + w.slice(1));
            const formattedName = namePieces.join(' ');
            
            products.push({
                name: formattedName,
                product_type: inv.product_type,
                total_stock: inv.total_stock,
                ordered: stats.ordered,
                remaining: remaining_stock,
                revenue: stats.revenue,
                status: isLow ? 'LOW' : 'OK'
            });
        });
        
        res.json({
            success: true,
            totalOrders,
            totalRevenue,
            totalProductsSold,
            lowStockCount,
            products
        });
        
    } catch (err) {
        console.error('Admin stats error:', err);
        res.status(500).json({ error: 'Server error fetching admin stats' });
    }
});

app.listen(port, () => {
    console.log(`Server running at http://localhost:${port}`);
});
