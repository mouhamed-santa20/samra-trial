-- نظام التقييمات: لينك طلب تقييم بعد التسليم، واختيار نشر الاسم
ALTER TABLE reviews ADD COLUMN show_name INTEGER NOT NULL DEFAULT 1;

ALTER TABLE orders ADD COLUMN review_token TEXT;
ALTER TABLE orders ADD COLUMN review_requested_at TEXT;
ALTER TABLE orders ADD COLUMN review_sent_at TEXT;
ALTER TABLE orders ADD COLUMN review_submitted_at TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_review_token ON orders(review_token);
CREATE INDEX IF NOT EXISTS idx_reviews_product_status ON reviews(product_id, status);
