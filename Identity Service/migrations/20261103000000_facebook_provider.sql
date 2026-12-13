-- Cho phép tài khoản tạo bằng Facebook
ALTER TABLE auth_accounts DROP CONSTRAINT IF EXISTS auth_accounts_auth_provider_check;
ALTER TABLE auth_accounts ADD CONSTRAINT auth_accounts_auth_provider_check
    CHECK (auth_provider IN ('password', 'google', 'facebook'));
