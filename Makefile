# TAIFAS: the usual entry points. `make help` lists them.
PY      := .venv/bin/python
PORT    ?= 8890
PAGES_PROJECT ?= taifas
-include deploy.env   # your own CLOUDFLARE_ACCOUNT_ID, URL and PAGES_PROJECT (not in git; see deploy.env.example)

.DEFAULT_GOAL := help
.PHONY: help build web deploy serve qa data data-check data-list clean

help:  ## this list
	@grep -E '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | awk -F ':.*## ' '{printf "  make %-11s %s\n", $$1, $$2}'

build:  ## site/src + site/data -> site/dist (needs only python3)
	python3 -I site/build.py --preview

web:  ## a folder to upload to any static hosting: site/dist/web (make web URL=https://your.domain for link previews)
	python3 -I site/build.py --web site/dist/web $(if $(URL),--url $(URL))

deploy:  ## build site/dist/web and publish it to Cloudflare Pages (needs deploy.env and a wrangler login)
	@test -n "$(CLOUDFLARE_ACCOUNT_ID)" || { echo "CLOUDFLARE_ACCOUNT_ID is not set: copy deploy.env.example to deploy.env"; exit 1; }
	python3 -I site/build.py --web site/dist/web $(if $(URL),--url $(URL))
	CLOUDFLARE_ACCOUNT_ID=$(CLOUDFLARE_ACCOUNT_ID) npx --yes wrangler@4 pages deploy site/dist/web --project-name $(PAGES_PROJECT) --branch main --commit-dirty=true

serve: build  ## build and serve at http://127.0.0.1:$(PORT)/preview.html
	python3 -m http.server $(PORT) --bind 127.0.0.1 --directory site/dist

node_modules: package.json
	npm install --no-audit --no-fund
	@touch node_modules

qa: build node_modules  ## open the site in four screen sizes; fails on console errors (needs Node and Chrome)
	node site/qa/check.mjs --dist site/dist --port 8891 --out .qa --viewports desktop,laptop,mobile,landscape

.venv: requirements.txt
	python3 -m venv .venv
	$(PY) -m pip install --quiet --upgrade pip
	$(PY) -m pip install --quiet -r requirements.txt
	@touch .venv

data: .venv  ## rebuild work/out and site/data from the sources (downloads what is not cached; see work/run.py)
	$(PY) work/run.py

data-check: .venv  ## rebuild and fail if any published figure changed
	$(PY) work/run.py
	git diff --stat --exit-code -- work/out site/data

data-list:  ## the pipeline steps, in order
	@python3 work/run.py --list

clean:  ## remove what the commands above generate (not the downloads)
	rm -rf site/dist .qa
