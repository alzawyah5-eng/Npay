ALTER TABLE npay_app.mobile_case_profiles ADD COLUMN disputed_fields text[] NOT NULL DEFAULT '{}',
 ADD CONSTRAINT mobile_review_known_fields CHECK(disputed_fields <@ ARRAY['name','phone','nationality','residence','dateOfBirth','issueDate','expiryDate']::text[] AND cardinality(disputed_fields)<=7);
