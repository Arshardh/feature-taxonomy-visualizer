# Taxonomy Visualizer

Taxonomy Visualizer is a small static web app for exploring the taxonomy of a software product from a YAML file. It renders the product hierarchy as an expandable graph so you can inspect categories, features, and sub-features in one view.

## Features

- Upload any `.yaml` or `.yml` taxonomy file from your machine
- Visualize product, category, feature, and sub-feature relationships as an interactive graph
- Search by name, code, tier, status, or description
- Inspect metadata and summary counts for the currently loaded taxonomy
- Run locally with no build step, or serve with Docker

## Repository Layout

```text
taxonomy-visualizer/
├── Dockerfile
├── README.md
└── app/
    ├── app.js
    ├── index.html
    └── styles.css
```

## Run Locally

Because the app is fully static, you can either open the HTML file directly or serve the app directory over HTTP.

### Option 1: Open directly

Open `app/index.html` in your browser.

### Option 2: Serve locally

```bash
cd app
python3 -m http.server 8000
```

Then open `http://localhost:8000`.

## Run With Docker

Build the image from the repository root:

```bash
docker build -t taxonomy-visualizer .
```

Run the container:

```bash
docker run --rm -p 8080:80 taxonomy-visualizer
```

Then open `http://localhost:8080`.

## Expected Taxonomy Shape

The uploaded YAML file should contain these top-level sections:

- `product`
- `categories`
- `features`

The app validates those sections before rendering the graph.
