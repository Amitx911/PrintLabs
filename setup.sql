CREATE DATABASE IF NOT EXISTS PrintLabs;
USE PrintLabs;

CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    email VARCHAR(255) NOT NULL UNIQUE,
    password VARCHAR(255) NOT NULL,
    role VARCHAR(20) DEFAULT 'user',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS inventory (
    id INT AUTO_INCREMENT PRIMARY KEY,
    product_type VARCHAR(100) NOT NULL UNIQUE,
    total_stock INT NOT NULL DEFAULT 0,
    low_stock_threshold INT NOT NULL DEFAULT 2000,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS orders (
    id INT AUTO_INCREMENT PRIMARY KEY,
    order_id VARCHAR(50) NOT NULL UNIQUE,
    user_email VARCHAR(255) NOT NULL,
    quantity INT NOT NULL,
    product_type VARCHAR(100) NOT NULL,
    price_per_unit DECIMAL(10,2) NOT NULL,
    total_price DECIMAL(10,2) NOT NULL,
    design_data_url LONGTEXT,
    full_name VARCHAR(255),
    phone VARCHAR(20),
    address_line TEXT,
    city VARCHAR(100),
    state VARCHAR(100),
    pincode VARCHAR(10),
    razorpay_order_id VARCHAR(100),
    razorpay_payment_id VARCHAR(100),
    payment_status VARCHAR(30) DEFAULT 'pending',
    status VARCHAR(50) DEFAULT 'pending',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_email) REFERENCES users(email) ON DELETE CASCADE,
    FOREIGN KEY (product_type) REFERENCES inventory(product_type) ON DELETE CASCADE
);

-- Insert test user (email: test@gmail.com, password: test@1234)
INSERT INTO users (email, password, role) VALUES (
    'test@gmail.com',
    '$2b$10$diX5N6yqOwMcpCz3Lc3JR.dSVdUFsbcFOdJWQbV1oFj2ljd3VGJoq',
    'admin'
) ON DUPLICATE KEY UPDATE email = email, role = 'admin';

INSERT INTO inventory (product_type, total_stock, low_stock_threshold) VALUES
('black_pouch', 10000, 2000),
('glass_jar', 15000, 2000),
('clear_bottle', 8000, 2000),
('cardboard_box', 20000, 2000)
ON DUPLICATE KEY UPDATE 
    total_stock = VALUES(total_stock),
    low_stock_threshold = VALUES(low_stock_threshold);
