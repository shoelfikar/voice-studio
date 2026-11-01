.PHONY: build web test

build: web
	CGO_ENABLED=0 go build -trimpath -o studio .

web: web/node_modules
	npm --prefix web run build

web/node_modules: web/package-lock.json
	npm --prefix web ci
	touch web/node_modules

test: web
	go vet ./...
	go test ./...
	npm --prefix web test
	npm --prefix web run e2e
