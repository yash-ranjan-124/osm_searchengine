\getenv app_password APP_PASSWORD
CREATE ROLE open_place LOGIN PASSWORD :'app_password';
GRANT CONNECT ON DATABASE places TO open_place;
GRANT USAGE ON SCHEMA public TO open_place;
