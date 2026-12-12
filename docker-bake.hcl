group "smoke" {
  targets = ["backend", "web"]
}

target "backend" {
  context = "./backend"
  dockerfile = "Dockerfile"
  tags = ["yuzhua-backend:local"]
  cache-from = ["type=gha,scope=yuzhua-backend"]
  cache-to = ["type=gha,mode=max,scope=yuzhua-backend"]
}

target "web" {
  context = "."
  dockerfile = "deploy/web/Dockerfile"
  tags = ["yuzhua-web:local"]
  args = { VITE_DEMO_PASSWORD = "123456" }
  cache-from = ["type=gha,scope=yuzhua-web"]
  cache-to = ["type=gha,mode=max,scope=yuzhua-web"]
}
