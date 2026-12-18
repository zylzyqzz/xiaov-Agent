#!/usr/bin/env bash
set -euo pipefail

DOMAIN="${1:-v.aimj.xin}"
CERT_DIR="/www/server/panel/vhost/cert/${DOMAIN}"
NGINX_CONF="/www/server/panel/vhost/nginx/${DOMAIN//./-}.conf"
NGINX_BIN="/www/server/nginx/sbin/nginx"

if [[ ! -f "${CERT_DIR}/fullchain.pem" || ! -f "${CERT_DIR}/privkey.pem" ]]; then
  echo "[Moss HTTPS] 未检测到证书文件："
  echo "  - ${CERT_DIR}/fullchain.pem"
  echo "  - ${CERT_DIR}/privkey.pem"
  echo "请在宝塔面板 → 网站/SSL → 申请 DNS-01 免费证书，或上传证书文件后再次执行本脚本。"
  exit 1
fi

cat > "${NGINX_CONF}" <<EOF
server {
    listen 80;
    server_name ${DOMAIN};

    location /.well-known/acme-challenge/ {
        root /var/www/certbot;
    }

    location / {
        return 301 https://\$host\$request_uri;
    }
}

server {
    listen 443 ssl;
    http2 on;
    server_name ${DOMAIN};

    ssl_certificate     ${CERT_DIR}/fullchain.pem;
    ssl_certificate_key ${CERT_DIR}/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_session_cache shared:MOSSSSL:10m;
    ssl_session_timeout 1d;

    client_max_body_size 30m;
    gzip on;
    gzip_types text/plain text/css application/json application/javascript image/svg+xml;

    location /api/events {
        proxy_pass http://127.0.0.1:3456;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
        proxy_buffering off;
        proxy_cache off;
        proxy_read_timeout 3600s;
    }

    location / {
        proxy_pass http://127.0.0.1:3456;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
        proxy_read_timeout 120s;
    }
}
EOF

"${NGINX_BIN}" -t
"${NGINX_BIN}" -s reload
echo "[Moss HTTPS] 已成功为 https://${DOMAIN} 启用 TLS 1.3 + HTTP/2！"
