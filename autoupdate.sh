#!/bin/bash
set -e

# Colors (disabled when not a TTY so pipes work)
if [[ -t 1 ]]; then
  RED='\033[0;31m'
  GREEN='\033[0;32m'
  YELLOW='\033[1;33m'
  BLUE='\033[0;34m'
  CYAN='\033[0;36m'
  BOLD='\033[1m'
  RESET='\033[0m'
else
  RED= GREEN= YELLOW= BLUE= CYAN= BOLD= RESET=
fi

STEP=0
step() { STEP=$((STEP + 1)); echo -e "${CYAN}[Step ${STEP}]${RESET} ${*}"; }
section() { echo -e "\n${BOLD}${BLUE}══════════════════════════════════════════════════════════${RESET}\n${BOLD}${BLUE}  ${*}${RESET}\n${BOLD}${BLUE}══════════════════════════════════════════════════════════${RESET}"; }
run() { echo -e "${YELLOW}  →${RESET} $*"; "$@"; }

section "Root package (forge-sql-orm)"
step "Updating dependencies (ncu -u)..."
run ncu -u --dep prod,dev,peer,optional
step "Removing node_modules and package-lock.json..."
run rm -rf node_modules package-lock.json
step "Installing dependencies (npm i --ignore-scripts)..."
run npm i --ignore-scripts
step "Running knip..."
run npm run knip
step "Running lint:fix..."
run npm run lint:fix
step "Building..."
run npm run build
step "Staging package.json and package-lock.json..."
run git add package.json package-lock.json
(
section "forge-sql-orm-cli"
step "Updating dependencies (ncu -u)..."
cd forge-sql-orm-cli
run ncu -u --dep prod,dev,peer,optional
step "Removing node_modules and package-lock.json..."
run rm -rf node_modules package-lock.json
step "Installing dependencies (npm i --ignore-scripts)..."
run npm i --ignore-scripts
step "Running knip..."
run npm run knip
step "Running lint:fix..."
run npm run lint:fix
step "Building CLI..."
run npm run build
)
(
section "forge-sql-orm-extra"
step "Updating dependencies (ncu -u)..."
cd forge-sql-orm-extra
run ncu -u --dep prod,dev,peer,optional
step "Removing node_modules and package-lock.json..."
run rm -rf node_modules package-lock.json
step "Installing dependencies (npm i --ignore-scripts)..."
run npm i --ignore-scripts
step "Running knip..."
run npm run knip
step "Building EXTRA..."
run npm run build
)
(
section "CI tools (.github/ci-tools)"
step "Updating dependencies (ncu -u)..."
cd .github/ci-tools
run ncu -u --dep prod,dev,peer,optional
step "Removing node_modules and package-lock.json..."
run rm -rf node_modules package-lock.json
step "Installing dependencies (npm i --ignore-scripts)..."
run npm i --ignore-scripts
step "Verifying the tools still work (license:check with the updated checker)..."
cd ../..
PATH="$PWD/.github/ci-tools/node_modules/.bin:$PATH" run npm run license:check > /dev/null
step "Staging package.json and package-lock.json..."
run git add .github/ci-tools/package.json .github/ci-tools/package-lock.json
)
section "Examples"
cd examples

section "forge-sql-orm-example-drizzle-driver-simple"
cd forge-sql-orm-example-drizzle-driver-simple
step "Removing node_modules and lock file..."
run rm -rf node_modules package-lock.json
step "Updating dependencies (ncu)..."
run ncu -u --dep prod,dev,peer,optional
step "Installing dependencies..."
run npm i --ignore-scripts
step "Running knip..."
run npm run knip
step "Staging package files..."
run git add package.json package-lock.json
step "Static UI: removing and updating deps..."
cd static/forge-orm-example
run rm -rf node_modules # package-lock.json
run ncu -u --dep prod,dev,peer,optional
# run rm -rf package-lock.json
step "Static UI: installing and knip..."
run npm i --ignore-scripts
run npm run knip
step "Static UI: building..."
run npm run build
step "Staging package files..."
run git add package.json package-lock.json
cd ../../..

section "forge-sql-orm-example-dynamic"
cd forge-sql-orm-example-dynamic
step "Removing node_modules and lock file..."
run rm -rf node_modules package-lock.json
step "Updating dependencies (ncu)..."
run ncu -u --dep prod,dev,peer,optional
step "Installing dependencies..."
run npm i --ignore-scripts
step "Running knip..."
run npm run knip
step "Staging package files..."
run git add package.json package-lock.json
step "Static UI: removing and updating deps..."
cd static/forge-orm-example
run rm -rf node_modules #  package-lock.json
run ncu -u --dep prod,dev,peer,optional
# run rm -rf package-lock.json
step "Static UI: installing and knip..."
run npm i --ignore-scripts
run npm run knip
step "Static UI: building..."
run npm run build
step "Staging package files..."
run git add package.json package-lock.json
cd ../../..

section "forge-sql-orm-example-optimistic-locking"
cd forge-sql-orm-example-optimistic-locking
step "Removing node_modules and lock file..."
run rm -rf node_modules package-lock.json
step "Updating dependencies (ncu)..."
run ncu -u --dep prod,dev,peer,optional
step "Installing dependencies..."
run npm i --ignore-scripts
step "Running knip..."
run npm run knip
step "Staging package files..."
run git add package.json package-lock.json
step "Static UI: removing and updating deps..."
cd static/forge-orm-example
run rm -rf node_modules # package-lock.json
run ncu -u --dep prod,dev,peer,optional
# run rm -rf package-lock.json
step "Static UI: installing and knip..."
run npm i --ignore-scripts
run npm run knip
step "Static UI: building..."
run npm run build
step "Staging package files..."
run git add package.json package-lock.json
cd ../../..

section "forge-sql-orm-example-query-analyses"
cd forge-sql-orm-example-query-analyses
step "Removing node_modules and lock file..."
run rm -rf node_modules package-lock.json
step "Updating dependencies (ncu)..."
run ncu -u --dep prod,dev,peer,optional
step "Installing dependencies..."
run npm i --ignore-scripts
step "Running knip..."
run npm run knip
step "Staging package files..."
run git add package.json package-lock.json
step "Static UI: removing and updating deps..."
cd static/forge-orm-example
run rm -rf node_modules # package-lock.json
run ncu -u --dep prod,dev,peer,optional
# run rm -rf package-lock.json
step "Static UI: installing and knip..."
run npm i --ignore-scripts
run npm run knip
step "Static UI: building..."
run npm run build
step "Staging package files..."
run git add package.json package-lock.json
cd ../../..

section "forge-sql-orm-example-simple"
cd forge-sql-orm-example-simple
step "Removing node_modules and lock file..."
run rm -rf node_modules package-lock.json
step "Updating dependencies (ncu)..."
run ncu -u --dep prod,dev,peer,optional
step "Installing dependencies..."
run npm i --ignore-scripts
step "Running knip..."
run npm run knip
step "Staging package files..."
run git add package.json package-lock.json
step "Static UI: removing and updating deps..."
cd static/forge-orm-example
run rm -rf node_modules # package-lock.json
run ncu -u --dep prod,dev,peer,optional
# run rm -rf package-lock.json
step "Static UI: installing and knip..."
run npm i --ignore-scripts
run npm run knip
step "Static UI: building..."
run npm run build
step "Staging package files..."
run git add package.json package-lock.json
cd ../../..

section "forge-sql-orm-example-checklist"
cd forge-sql-orm-example-checklist
step "Removing node_modules and lock file..."
run rm -rf node_modules package-lock.json
step "Updating dependencies (ncu)..."
run ncu -u --dep prod,dev,peer,optional
step "Installing dependencies..."
run npm i --ignore-scripts
step "Running knip..."
run npm run knip
step "Staging package files..."
run git add package.json package-lock.json
step "Static UI: removing and updating deps..."
cd static/forge-orm-example
run rm -rf node_modules # package-lock.json
run ncu -u --dep prod,dev,peer,optional
# run rm -rf package-lock.json
step "Static UI: installing and knip..."
run npm i --ignore-scripts
run npm run knip
step "Static UI: building..."
run npm run build
step "Staging package files..."
run git add package.json package-lock.json
cd ../../..

section "forge-sql-orm-example-org-tracker"
cd forge-sql-orm-example-org-tracker
step "Removing node_modules and lock file..."
run rm -rf node_modules package-lock.json
step "Updating dependencies (ncu)..."
run ncu -u --dep prod,dev,peer,optional
step "Installing dependencies..."
run npm i --ignore-scripts
step "Running knip..."
run npm run knip
step "Staging package files..."
run git add package.json package-lock.json
step "Static UI: removing and updating deps..."
cd static/forge-orm-example
run rm -rf node_modules # package-lock.json
run ncu -u --dep prod,dev,peer,optional
# run rm -rf package-lock.json
step "Static UI: installing and knip..."
run npm i --ignore-scripts
run npm run knip
step "Static UI: building..."
run npm run build
step "Staging package files..."
run git add package.json package-lock.json
cd ../../..

section "forge-sql-orm-example-sql-executor"
cd forge-sql-orm-example-sql-executor
step "Removing node_modules and lock file..."
run rm -rf node_modules package-lock.json
step "Updating dependencies (ncu)..."
run ncu -u --dep prod,dev,peer,optional
step "Installing dependencies..."
run npm i --ignore-scripts
step "Running knip..."
run npm run knip
step "Staging package files..."
run git add package.json package-lock.json
step "Static UI: removing and updating deps..."
cd static/forge-orm-example
run rm -rf node_modules #package-lock.json
run ncu -u --dep prod,dev,peer,optional
# run rm -rf package-lock.json
step "Static UI: installing and knip..."
run npm i --ignore-scripts
run npm run knip
step "Static UI: building..."
run npm run build
step "Staging package files..."
run git add package.json package-lock.json
cd ../../..

section "forge-sql-orm-example-cache"
cd forge-sql-orm-example-cache
step "Removing node_modules and lock file..."
run rm -rf node_modules package-lock.json
step "Updating dependencies (ncu)..."
run ncu -u --dep prod,dev,peer,optional
step "Installing dependencies..."
run npm i --ignore-scripts
step "Running knip..."
run npm run knip
step "Staging package files..."
run git add package.json package-lock.json
step "Static UI: removing and updating deps..."
cd static/forge-orm-example
run rm -rf node_modules # package-lock.json
run ncu -u --dep prod,dev,peer,optional
# run rm -rf package-lock.json
step "Static UI: installing and knip..."
run npm i --ignore-scripts
run npm run knip
step "Static UI: building..."
run npm run build
step "Staging package files..."
run git add package.json package-lock.json
cd ../../..


section "forge-sql-orm-example-atlascamp"
cd forge-sql-orm-example-atlascamp
step "Removing node_modules and lock file..."
run rm -rf node_modules package-lock.json
step "Updating dependencies (ncu)..."
run ncu -u --dep prod,dev,peer,optional
step "Installing dependencies..."
run npm i --ignore-scripts
step "Running knip..."
run npm run knip
step "Staging package files..."
run git add package.json package-lock.json
step "Static UI: removing and updating deps..."
cd static/forge-orm-example
run rm -rf node_modules # package-lock.json
run ncu -u --dep prod,dev,peer,optional
# run rm -rf package-lock.json
step "Static UI: installing and knip..."
run npm i --ignore-scripts
run npm run knip
step "Static UI: building..."
run npm run build
step "Staging package files..."
run git add package.json package-lock.json
cd ../../..

section "forge-sql-orm-example-vector"
cd forge-sql-orm-example-vector
step "Removing node_modules and lock file..."
run rm -rf node_modules package-lock.json
step "Updating dependencies (ncu)..."
run ncu -u --dep prod,dev,peer,optional
step "Installing dependencies..."
run npm i --ignore-scripts
step "Running knip..."
run npm run knip
step "Staging package files..."
run git add package.json package-lock.json
step "Static UI: removing and updating deps..."
cd static/forge-orm-example
run rm -rf node_modules # package-lock.json
run ncu -u --dep prod,dev,peer,optional
# run rm -rf package-lock.json
step "Static UI: installing and knip..."
run npm i --ignore-scripts
run npm run knip
step "Static UI: building..."
run npm run build
step "Staging package files..."
run git add package.json package-lock.json
cd ../../..

section "forge-sql-orm-example-ai"
cd forge-sql-orm-example-ai
step "Removing node_modules and lock file..."
run rm -rf node_modules package-lock.json
step "Updating dependencies (ncu)..."
run ncu -u --dep prod,dev,peer,optional
step "Installing dependencies..."
run npm i --ignore-scripts
step "Running knip..."
run npm run knip
step "Staging package files..."
run git add package.json package-lock.json
step "Static UI: removing and updating deps..."
cd static/forge-orm-example
run rm -rf node_modules # package-lock.json
run ncu -u --dep prod,dev,peer,optional
# run rm -rf package-lock.json
step "Static UI: installing and knip..."
run npm i --ignore-scripts
run npm run knip
step "Static UI: building..."
run npm run build
step "Staging package files..."
run git add package.json package-lock.json
cd ../../..

section "forge-sql-orm-example-backend-ai"
cd forge-sql-orm-example-backend-ai
step "Removing node_modules and lock file..."
run rm -rf node_modules package-lock.json
step "Updating dependencies (ncu)..."
run ncu -u --dep prod,dev,peer,optional
step "Installing dependencies..."
run npm i --ignore-scripts
step "Running knip..."
run npm run knip
step "Staging package files..."
run git add package.json package-lock.json
step "Static UI: removing and updating deps..."
cd ai-lib
run rm -rf node_modules package-lock.json
run ncu -u --dep prod,dev,peer,optional
step "AI-LIB: installing..."
run npm i --ignore-scripts
step "AI-LIB: building..."
run npm run build:arm64
step "Staging static build..."
sleep 2
run git add package.json package-lock.json
cd ../static/forge-orm-example
run rm -rf node_modules # package-lock.json
run ncu -u --dep prod,dev,peer,optional
# run rm -rf package-lock.json
step "Static UI: installing and knip..."
run npm i --ignore-scripts
run npm run knip
step "Static UI: building..."
run npm run build
step "Staging package files..."
run git add package.json package-lock.json
cd ../../..

section "forge-sql-orm-example-ui-kit"
cd forge-sql-orm-example-ui-kit
step "Removing node_modules and lock file..."
run rm -rf node_modules # package-lock.json
step "Updating dependencies (ncu)..."
run ncu -u --dep prod,dev,peer,optional
step "Installing dependencies..."
run npm i --ignore-scripts
step "Running knip..."
run npm run knip
step "Building (build:ci)..."
run npm run build:ci
step "Staging package files..."
run git add package.json package-lock.json
cd ..

section "forge-sql-orm-example-nodenext-ts"
cd forge-sql-orm-example-nodenext-ts
step "Removing node_modules and lock file..."
run rm -rf node_modules package-lock.json
step "Updating dependencies (ncu)..."
run ncu -u --dep prod,dev,peer,optional
step "Installing dependencies..."
run npm i --ignore-scripts
step "Running knip..."
run npm run knip
step "Building (build:ci)..."
run npm run build:ci
step "Staging package files..."
run git add package.json package-lock.json
cd ..

section "forge-sql-orm-example-nodenext-js"
cd forge-sql-orm-example-nodenext-js
step "Removing node_modules and lock file..."
run rm -rf node_modules package-lock.json
step "Updating dependencies (ncu)..."
run ncu -u --dep prod,dev,peer,optional
step "Installing dependencies..."
run npm i --ignore-scripts
step "Running knip..."
run npm run knip
step "Building (build:ci)..."
run npm run build:ci
step "Staging package files..."
run git add package.json package-lock.json
cd ..

section "forge-sql-orm-example-webtriggers"
cd forge-sql-orm-example-webtriggers
step "Removing node_modules and lock file..."
run rm -rf node_modules package-lock.json
step "Updating dependencies (ncu)..."
run ncu -u --dep prod,dev,peer,optional
step "Installing dependencies..."
run npm i --ignore-scripts
step "Running knip..."
run npm run knip
step "Building (build:ci)..."
run npm run build:ci
step "Staging package files..."
run git add package.json package-lock.json
cd ..

section "Format"
cd ..
step "Running format..."
run npm run format
echo -e "\n${GREEN}${BOLD}Done.${RESET}\n"