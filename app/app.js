const state = {
  taxonomy: null,
  fullTree: null,
  selectedNodeId: null,
  collapsedNodes: new Set(),
  searchQuery: "",
  stats: null,
  flattened: new Map(),
};

const svg = d3.select("#graph-svg");
const zoomLayer = svg.append("g").attr("class", "zoom-layer");
const linkLayer = zoomLayer.append("g").attr("class", "link-layer");
const nodeLayer = zoomLayer.append("g").attr("class", "node-layer");
const graphTitle = document.querySelector("#graph-title");
const statusText = document.querySelector("#status-text");
const emptyState = document.querySelector("#empty-state");
const metricsPanel = document.querySelector("#metrics-panel");
const detailsContent = document.querySelector("#details-content");
const selectionType = document.querySelector("#selection-type");
const searchInput = document.querySelector("#search-input");
const expandAllButton = document.querySelector("#expand-all");
const collapseAllButton = document.querySelector("#collapse-all");
const uploadYamlButton = document.querySelector("#upload-yaml");
const fileInput = document.querySelector("#file-input");

const zoomBehavior = d3.zoom().scaleExtent([0.35, 2.2]).on("zoom", (event) => {
  zoomLayer.attr("transform", event.transform);
});

svg.call(zoomBehavior);

searchInput.addEventListener("input", (event) => {
  state.searchQuery = event.target.value.trim().toLowerCase();
  renderGraph();
});

expandAllButton.addEventListener("click", () => {
  if (!state.fullTree) {
    return;
  }

  state.collapsedNodes.clear();
  renderGraph();
});

collapseAllButton.addEventListener("click", () => {
  if (!state.fullTree) {
    return;
  }

  state.collapsedNodes = new Set(getCollapsibleNodeIds(state.fullTree));
  state.collapsedNodes.delete(state.fullTree?.id);

  for (const node of state.flattened.values()) {
    if (node.type === "category" && node.parentId === state.fullTree?.id) {
      state.collapsedNodes.delete(node.id);
    }
  }

  renderGraph();
});

uploadYamlButton.addEventListener("click", () => fileInput.click());

fileInput.addEventListener("change", async (event) => {
  const file = event.target.files?.[0];

  if (!file) {
    return;
  }

  try {
    statusText.textContent = `Loading ${file.name}...`;
    const content = await file.text();
    const parsed = jsyaml.load(content);
    applyTaxonomy(parsed, file.name);
  } catch (error) {
    showError(`Could not parse ${file.name}: ${error.message}`);
  } finally {
    fileInput.value = "";
  }
});

function applyTaxonomy(taxonomy, label) {
  validateTaxonomy(taxonomy);

  state.taxonomy = taxonomy;
  state.fullTree = buildTree(taxonomy);
  state.stats = buildStats(taxonomy);
  state.flattened = new Map();
  flattenTree(state.fullTree, state.flattened);
  state.collapsedNodes = buildDefaultCollapsedSet(state.fullTree);
  state.selectedNodeId = state.fullTree.id;

  graphTitle.textContent = `${taxonomy.product?.name || "Taxonomy"} graph`;
  statusText.textContent = `Loaded ${label}`;

  renderMetrics();
  renderDetails(state.fullTree);
  renderGraph();
}

function validateTaxonomy(taxonomy) {
  if (!taxonomy || typeof taxonomy !== "object") {
    throw new Error("Invalid YAML document");
  }

  if (!taxonomy.product || !Array.isArray(taxonomy.categories) || !Array.isArray(taxonomy.features)) {
    throw new Error("Expected product, categories, and features sections");
  }
}

function buildTree(taxonomy) {
  const categoryMap = new Map();
  const rootCategoryIds = [];

  for (const category of taxonomy.categories) {
    collectCategory(category, null, categoryMap, rootCategoryIds);
  }

  const featuresByCategory = new Map();

  for (const feature of taxonomy.features) {
    const categoryId = feature.category || "uncategorized";

    if (!featuresByCategory.has(categoryId)) {
      featuresByCategory.set(categoryId, []);
    }

    featuresByCategory.get(categoryId).push(feature);
  }

  const productNode = {
    id: `product:${taxonomy.product.id || "unknown"}`,
    type: "product",
    label: taxonomy.product.name || "Unnamed product",
    meta: taxonomy.product.id || "product",
    description: taxonomy.product.description || "",
    data: taxonomy.product,
    parentId: null,
    children: rootCategoryIds.map((categoryId) => buildCategoryNode(categoryId, categoryMap, featuresByCategory)),
  };

  return productNode;
}

function collectCategory(category, parentId, categoryMap, rootCategoryIds) {
  const categoryId = category.id;

  categoryMap.set(categoryId, {
    ...category,
    parentId,
    subCategoryIds: (category.sub_categories || []).map((item) => item.id),
  });

  if (parentId === null) {
    rootCategoryIds.push(categoryId);
  }

  for (const subCategory of category.sub_categories || []) {
    collectCategory(subCategory, categoryId, categoryMap, rootCategoryIds);
  }
}

function buildCategoryNode(categoryId, categoryMap, featuresByCategory) {
  const category = categoryMap.get(categoryId);
  const childCategories = (category.subCategoryIds || []).map((id) => buildCategoryNode(id, categoryMap, featuresByCategory));
  const categoryFeatures = (featuresByCategory.get(categoryId) || []).map((feature) => buildFeatureNode(feature, categoryId));

  return {
    id: `category:${category.id}`,
    type: "category",
    label: category.name,
    meta: category.id,
    description: category.description || "",
    data: category,
    parentId: category.parentId ? `category:${category.parentId}` : null,
    children: [...childCategories, ...categoryFeatures],
  };
}

function buildFeatureNode(feature, fallbackCategory) {
  const categoryId = feature.category || fallbackCategory || "unknown";

  return {
    id: `feature:${feature.code}`,
    type: "feature",
    label: feature.name || feature.code,
    meta: feature.code,
    description: feature.description || "",
    data: {
      ...feature,
      category: categoryId,
    },
    parentId: `category:${categoryId}`,
    children: (feature.sub_features || []).map((subFeature) => buildFeatureNode({ ...subFeature, category: subFeature.category || categoryId }, categoryId)),
  };
}

function buildStats(taxonomy) {
  let nestedFeatureCount = 0;

  for (const feature of taxonomy.features) {
    nestedFeatureCount += countNestedFeatures(feature);
  }

  return {
    topCategories: taxonomy.categories.length,
    totalCategories: countCategories(taxonomy.categories),
    topFeatures: taxonomy.features.length,
    subFeatures: nestedFeatureCount,
    activeFlags: countFlags(taxonomy.features),
    statuses: collectDistinct(taxonomy.features, (feature) => feature.status),
  };
}

function countCategories(categories) {
  return categories.reduce((total, category) => total + 1 + countCategories(category.sub_categories || []), 0);
}

function countNestedFeatures(feature) {
  return (feature.sub_features || []).reduce((total, subFeature) => total + 1 + countNestedFeatures(subFeature), 0);
}

function countFlags(features) {
  return features.reduce((total, feature) => {
    const ownFlags = Array.isArray(feature.flags) ? feature.flags.filter((item) => item.is_enabled).length : 0;
    const subFlags = (feature.sub_features || []).reduce((innerTotal, subFeature) => innerTotal + countFlags([subFeature]), 0);
    return total + ownFlags + subFlags;
  }, 0);
}

function collectDistinct(features, getter) {
  const values = new Set();

  const visit = (featureList) => {
    for (const feature of featureList) {
      const value = getter(feature);

      if (value) {
        values.add(value);
      }

      visit(feature.sub_features || []);
    }
  };

  visit(features);
  return values.size;
}

function flattenTree(node, target) {
  target.set(node.id, node);

  for (const child of node.children || []) {
    flattenTree(child, target);
  }
}

function buildDefaultCollapsedSet(root) {
  const collapsed = new Set();

  for (const node of getAllNodes(root)) {
    if ((node.type === "category" || node.type === "feature") && node.children?.length) {
      const shouldCollapse = node.type === "feature" || node.parentId?.startsWith("category:");

      if (shouldCollapse) {
        collapsed.add(node.id);
      }
    }
  }

  collapsed.delete(root.id);

  for (const node of root.children || []) {
    collapsed.delete(node.id);
  }

  return collapsed;
}

function getAllNodes(root) {
  const nodes = [];
  const stack = [root];

  while (stack.length) {
    const current = stack.pop();
    nodes.push(current);
    stack.push(...(current.children || []));
  }

  return nodes;
}

function getCollapsibleNodeIds(root) {
  return getAllNodes(root)
    .filter((node) => node.children?.length)
    .map((node) => node.id);
}

function renderMetrics() {
  if (!state.stats) {
    metricsPanel.innerHTML = [
      ["Top categories", "-"],
      ["Total categories", "-"],
      ["Top features", "-"],
      ["Sub-features", "-"],
      ["Enabled flags", "-"],
      ["Statuses used", "-"],
    ]
      .map(
        ([label, value]) => `
          <div class="metric-card">
            <span class="meta-label">${escapeHtml(label)}</span>
            <span class="metric-value">${value}</span>
          </div>
        `
      )
      .join("");
    return;
  }

  const cards = [
    ["Top categories", state.stats.topCategories],
    ["Total categories", state.stats.totalCategories],
    ["Top features", state.stats.topFeatures],
    ["Sub-features", state.stats.subFeatures],
    ["Enabled flags", state.stats.activeFlags],
    ["Statuses used", state.stats.statuses],
  ];

  metricsPanel.innerHTML = cards
    .map(
      ([label, value]) => `
        <div class="metric-card">
          <span class="meta-label">${escapeHtml(label)}</span>
          <span class="metric-value">${value}</span>
        </div>
      `
    )
    .join("");
}

function renderDetails(node) {
  selectionType.textContent = node.type;
  selectionType.className = `pill pill-${node.type}`;

  const content = [];
  const data = node.data || {};

  content.push(`<div><h3>${escapeHtml(node.label)}</h3>${node.meta ? `<p class="muted">${escapeHtml(node.meta)}</p>` : ""}</div>`);

  if (node.description) {
    content.push(`<p>${escapeHtml(node.description)}</p>`);
  }

  const metaCards = [];

  if (node.type === "product") {
    metaCards.push(metaCard("Version", data.version || "-"));
    metaCards.push(metaCard("Owner", data.team_owner || "-"));
    metaCards.push(metaCard("Category", data.category || "-"));
    metaCards.push(metaCard("Active", data.is_active === false ? "No" : "Yes"));
  }

  if (node.type === "category") {
    metaCards.push(metaCard("Category id", data.id || "-"));
    metaCards.push(metaCard("Parent", data.parentId || data.parent_category_id || "Top level"));
    metaCards.push(metaCard("Sub-categories", String((data.subCategoryIds || []).length)));
    metaCards.push(metaCard("Direct children", String((node.children || []).length)));
  }

  if (node.type === "feature") {
    metaCards.push(metaCard("Category", data.category || "-"));
    metaCards.push(metaCard("Tier", data.tier || "-"));
    metaCards.push(metaCard("Status", data.status || "-"));
    metaCards.push(metaCard("Introduced", data.availability?.introduced_in || "-"));
  }

  if (metaCards.length) {
    content.push(`<div class="meta-grid">${metaCards.join("")}</div>`);
  }

  if (Array.isArray(data.flags) && data.flags.length) {
    content.push(sectionWithChips("Flags", data.flags.map((flag) => `${flag.key}${flag.is_enabled ? " (on)" : " (off)"}`), "feature"));
  }

  if (data.tracking) {
    const trackingItems = [
      data.tracking.event_name,
      data.tracking.event_category,
      ...(data.tracking.platforms || []),
    ].filter(Boolean);

    if (trackingItems.length) {
      content.push(sectionWithChips("Tracking", trackingItems, node.type === "feature" ? "feature" : "category"));
    }
  }

  const dimensionNames = (data.tracking?.dimensions || []).map((item) => item.name).filter(Boolean);

  if (dimensionNames.length) {
    content.push(sectionWithChips("Dimensions", dimensionNames, "category"));
  }

  if (node.children?.length) {
    content.push(sectionWithChips("Children", node.children.map((child) => child.label), node.type));
  }

  detailsContent.innerHTML = content.join("");
}

function metaCard(label, value) {
  return `
    <div class="meta-card">
      <span class="meta-label">${escapeHtml(label)}</span>
      <strong>${escapeHtml(value)}</strong>
    </div>
  `;
}

function sectionWithChips(title, values, chipType) {
  const chips = values
    .map((value) => `<span class="chip chip-${chipType}">${escapeHtml(value)}</span>`)
    .join("");

  return `
    <div>
      <span class="meta-label">${escapeHtml(title)}</span>
      <div class="list-chips">${chips}</div>
    </div>
  `;
}

function renderGraph() {
  if (!state.fullTree) {
    return;
  }

  const visibleTree = buildVisibleTree(state.fullTree, state.searchQuery);

  if (!visibleTree) {
    linkLayer.selectAll("*").remove();
    nodeLayer.selectAll("*").remove();
    emptyState.hidden = false;
    return;
  }

  emptyState.hidden = true;

  const root = d3.hierarchy(visibleTree);
  const treeLayout = d3.tree().nodeSize([48, 280]);
  treeLayout(root);

  const nodes = root.descendants();
  const links = root.links();
  const minX = d3.min(nodes, (node) => node.x) ?? 0;
  const maxX = d3.max(nodes, (node) => node.x) ?? 0;
  const maxY = d3.max(nodes, (node) => node.y) ?? 0;
  const width = maxY + 380;
  const height = maxX - minX + 180;
  const yOffset = 160;
  const xOffset = 90 - minX;

  svg.attr("viewBox", `0 0 ${width} ${Math.max(height, 260)}`);

  const linkSelection = linkLayer.selectAll("path.link").data(links, (link) => link.target.data.id);

  linkSelection
    .join(
      (enter) => enter.append("path").attr("class", "link"),
      (update) => update,
      (exit) => exit.remove()
    )
    .attr(
      "d",
      d3.linkHorizontal()
        .x((link) => link.y + yOffset)
        .y((link) => link.x + xOffset)
    );

  const nodeSelection = nodeLayer.selectAll("g.node").data(nodes, (node) => node.data.id);

  const nodeEnter = nodeSelection
    .enter()
    .append("g")
    .attr("class", (node) => `node ${node.data.type}`)
    .style("cursor", "pointer")
    .on("click", (_, node) => handleNodeClick(node.data));

  nodeEnter.append("circle").attr("r", (node) => nodeRadius(node.data));
  nodeEnter.append("text").attr("class", "node-label").attr("dy", -5).attr("x", 18);
  nodeEnter.append("text").attr("class", "node-meta").attr("dy", 13).attr("x", 18);

  const mergedNodes = nodeEnter.merge(nodeSelection);

  mergedNodes
    .attr("transform", (node) => `translate(${node.y + yOffset}, ${node.x + xOffset})`)
    .attr("class", (node) => {
      const classes = ["node", node.data.type];

      if (node.data.id === state.selectedNodeId) {
        classes.push("selected");
      }

      if (node.data.matched) {
        classes.push("match");
      }

      return classes.join(" ");
    });

  mergedNodes.select(".node-label").text((node) => truncate(node.data.label, 36));
  mergedNodes.select(".node-meta").text((node) => truncate(node.data.meta, 40));
  nodeSelection.exit().remove();
}

function buildVisibleTree(node, query) {
  const normalizedQuery = query.trim();
  const isMatch = matchesQuery(node, normalizedQuery);
  const visibleChildren = [];

  for (const child of node.children || []) {
    const visibleChild = buildVisibleTree(child, normalizedQuery);

    if (visibleChild) {
      visibleChildren.push(visibleChild);
    }
  }

  const hasQuery = normalizedQuery.length > 0;
  const isCollapsed = !hasQuery && state.collapsedNodes.has(node.id);
  const shouldKeep = !hasQuery || isMatch || visibleChildren.length > 0;

  if (!shouldKeep) {
    return null;
  }

  return {
    ...node,
    matched: isMatch,
    children: isCollapsed ? [] : visibleChildren,
  };
}

function matchesQuery(node, query) {
  if (!query) {
    return false;
  }

  const haystack = [
    node.label,
    node.meta,
    node.description,
    node.data?.tier,
    node.data?.status,
    node.data?.category,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  return haystack.includes(query);
}

function handleNodeClick(node) {
  const actualNode = state.flattened.get(node.id) || node;

  state.selectedNodeId = actualNode.id;
  renderDetails(actualNode);

  if (actualNode.children?.length) {
    if (state.collapsedNodes.has(actualNode.id)) {
      state.collapsedNodes.delete(actualNode.id);
    } else {
      state.collapsedNodes.add(actualNode.id);
    }
  }

  renderGraph();
}

function nodeRadius(node) {
  if (node.type === "product") {
    return 11;
  }

  if (node.type === "category") {
    return 9;
  }

  return 7;
}

function truncate(value, limit) {
  if (!value) {
    return "";
  }

  return value.length > limit ? `${value.slice(0, limit - 1)}...` : value;
}

function showError(message) {
  statusText.textContent = message;
  graphTitle.textContent = "Taxonomy graph";
  state.taxonomy = null;
  state.fullTree = null;
  state.stats = null;
  state.flattened = new Map();
  state.collapsedNodes = new Set();
  state.selectedNodeId = null;
  renderMetrics();
  detailsContent.innerHTML = `<p>${escapeHtml(message)}</p>`;
  selectionType.textContent = "status";
  selectionType.className = "pill pill-category";
  linkLayer.selectAll("*").remove();
  nodeLayer.selectAll("*").remove();
  emptyState.hidden = false;
}

function renderWelcomeState() {
  graphTitle.textContent = "Taxonomy graph";
  renderMetrics();
  selectionType.textContent = "ready";
  selectionType.className = "pill pill-category";
  detailsContent.innerHTML = [
    "<div><h3>No taxonomy loaded</h3><p class=\"muted\">Open a YAML taxonomy file to inspect its structure.</p></div>",
    sectionWithChips("Expected sections", ["product", "categories", "features"], "category"),
  ].join("");
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

renderWelcomeState();