-- Báo giá: chiết khấu, thuế VAT và đơn vị tính cho từng hạng mục
ALTER TABLE quotations
    ADD COLUMN IF NOT EXISTS discount_amount BIGINT NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
    ADD COLUMN IF NOT EXISTS vat_rate SMALLINT NOT NULL DEFAULT 0 CHECK (vat_rate BETWEEN 0 AND 20);

ALTER TABLE quotation_items
    ADD COLUMN IF NOT EXISTS unit VARCHAR(30);
