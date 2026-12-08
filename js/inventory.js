(function () {
  "use strict";

  var cache = { products: [] };
  var modalProduct;
  var modalEdit;
  var modalDiscontinue;

  function $(id) {
    return document.getElementById(id);
  }

  function formatZar(amount) {
    return new Intl.NumberFormat("en-ZA", {
      style: "currency",
      currency: "ZAR",
      minimumFractionDigits: 2,
    }).format(Number(amount) || 0);
  }

  function qty(p) {
    return Number(p.StockLevel || 0);
  }

  function unitPrice(p) {
    return Number(p.UnitPrice || 0);
  }

  function isLow(p) {
    return p.IsActive !== false && qty(p) < Number(p.MinStockLevel);
  }

  function isOut(p) {
    return p.IsActive !== false && qty(p) === 0;
  }

  function unitCost(p) {
    return Number(p.UnitCost != null ? p.UnitCost : p.CostPrice || 0);
  }

  function marginPct(p) {
    var price = unitPrice(p);
    if (!(price > 0)) return null;
    return ((price - unitCost(p)) / price) * 100;
  }

  function formatMargin(p) {
    var m = marginPct(p);
    if (m == null || isNaN(m)) return "—";
    return m.toFixed(0) + "%";
  }

  function showAlert(message, kind) {
    if (window.RootzLayout && RootzLayout.toast) RootzLayout.toast(message, kind || "success");
  }

  function setError(id, message) {
    var box = $(id);
    if (!box) return;
    if (!message) {
      box.classList.add("d-none");
      box.textContent = "";
      return;
    }
    box.textContent = message;
    box.classList.remove("d-none");
  }

  function findProduct(id) {
    var wanted = String(id);
    for (var i = 0; i < cache.products.length; i++) {
      if (String(cache.products[i].ProductID) === wanted) return cache.products[i];
    }
    return null;
  }

  function setSelectValue(selectEl, value) {
    if (!selectEl) return;
    var wanted = String(value == null ? "" : value);
    var i;
    for (i = 0; i < selectEl.options.length; i++) {
      if (selectEl.options[i].value === wanted) {
        selectEl.value = wanted;
        return;
      }
    }
    if (wanted) {
      var opt = document.createElement("option");
      opt.value = wanted;
      opt.textContent = wanted;
      selectEl.appendChild(opt);
      selectEl.value = wanted;
    }
  }

  function formatUpdated(iso) {
    if (!iso) return "—";
    var d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleString("en-ZA", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function categoryClass(category) {
    return "inv-cat";
  }

  function visibleProducts() {
    var q = String($("productSearch").value || "").toLowerCase().trim();
    var category = $("filterCategory").value;
    var lowOnly = $("filterLowOnly").checked;
    return cache.products.filter(function (p) {
      if (p.IsActive === false) return false;
      if (category && p.Category !== category) return false;
      if (lowOnly && !isLow(p)) return false;
      if (!q) return true;
      var blob = (p.ProductName + " " + p.Category + " " + (p.Supplier || "")).toLowerCase();
      return blob.indexOf(q) !== -1;
    });
  }

  function renderStats() {
    var active = cache.products.filter(function (p) {
      return p.IsActive !== false;
    });
    var low = active.filter(isLow);
    var invValue = 0;
    active.forEach(function (p) {
      invValue += qty(p) * unitPrice(p);
    });
    $("statTotalProducts").textContent = String(active.length);
    $("statLowStockItems").textContent = String(low.length);
    $("statInventoryValue").textContent = formatZar(invValue);
    if ($("statTotalValue")) $("statTotalValue").textContent = formatZar(invValue);
    $("lowStockBadge").textContent = "⚠ " + low.length + " Low Stock Alerts";
    if ($("statTotalTrend")) {
      $("statTotalTrend").innerHTML = '<i class="inv-kpi-dot"></i>In catalogue';
    }
    if ($("statLowTrend")) {
      $("statLowTrend").innerHTML =
        low.length > 0
          ? '<i class="inv-kpi-dot is-warn"></i>Needs attention'
          : '<i class="inv-kpi-dot is-ok"></i>All healthy';
    }
    if ($("statValueTrend")) {
      $("statValueTrend").innerHTML = '<i class="inv-kpi-dot"></i>At unit price';
    }
    if ($("statTotalValueTrend")) {
      $("statTotalValueTrend").innerHTML = '<i class="inv-kpi-dot"></i>Current on-hand';
    }
  }

  function applyInventoryFilter(kind) {
    if ($("filterLowOnly")) $("filterLowOnly").checked = kind === "low";
    if (kind === "all" && $("filterCategory")) $("filterCategory").value = "";
    renderTable();
    var list = $("inventoryListCard");
    if (list && list.scrollIntoView) list.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function renderTable() {
    var tbody = $("inventoryBody");
    var rows = visibleProducts().slice().sort(function (a, b) {
      if (isLow(b) !== isLow(a)) return isLow(b) ? 1 : -1;
      return String(a.ProductName).localeCompare(String(b.ProductName));
    });
    $("inventoryListTitle").textContent = "Inventory List (" + rows.length + " items)";

    if (!rows.length) {
      tbody.innerHTML = RootzLayout.emptyRow(9, {
        icon: "boxes-stacked",
        title: "No products here",
        message: "Adjust your filters, or add a product to the inventory.",
        action: "add-product",
        actionLabel: "Add Product",
      });
      return;
    }

    tbody.innerHTML = rows
      .map(function (p) {
        var low = isLow(p);
        var out = isOut(p);
        var warn = out
          ? ' <i class="fas fa-triangle-exclamation text-danger" title="Out of stock"></i>'
          : low
            ? ' <i class="fas fa-triangle-exclamation text-danger" title="Below reorder level"></i>'
            : "";
        var qtyClass = out || low ? ' class="inv-qty-low"' : "";
        return (
          "<tr" +
          (low || out ? ' class="inv-row-low"' : "") +
          ">" +
          "<td><div class=\"inv-name\">" +
          p.ProductName +
          warn +
          "</div></td>" +
          '<td><span class="' +
          categoryClass(p.Category) +
          '">' +
          p.Category +
          "</span></td>" +
          "<td>" +
          (p.Supplier || "—") +
          "</td>" +
          "<td" +
          qtyClass +
          ">" +
          qty(p) +
          "</td>" +
          "<td>" +
          p.MinStockLevel +
          "</td>" +
          "<td>" +
          formatZar(unitCost(p)) +
          "</td>" +
          "<td>" +
          formatZar(unitPrice(p)) +
          "</td>" +
          '<td class="inv-margin">' +
          formatMargin(p) +
          "</td>" +
          '<td class="text-end">' +
          '<div class="table-actions">' +
          '<button type="button" class="table-action table-action--edit" data-action="edit" data-id="' +
          String(p.ProductID) +
          '" aria-label="Edit"><i class="fa-regular fa-pen-to-square"></i></button>' +
          '<button type="button" class="table-action table-action--danger" data-action="discontinue" data-id="' +
          String(p.ProductID) +
          '" aria-label="Discontinue"><i class="fa-regular fa-trash-can"></i></button>' +
          "</div>" +
          "</td>" +
          "</tr>"
        );
      })
      .join("");
  }

  function showLoadError(message) {
    showAlert(message, "danger");
    var tbody = $("inventoryBody");
    if (tbody) {
      tbody.innerHTML =
        RootzLayout.emptyRow(9, {
          icon: "triangle-exclamation",
          title: "Could not load inventory",
          message: message || "Refresh the page and try again.",
        });
    }
    if ($("inventoryListTitle")) {
      $("inventoryListTitle").textContent = "Inventory List (unable to load)";
    }
  }

  async function refresh() {
    cache.products = await RootzData.getInventory();
    if (!Array.isArray(cache.products)) cache.products = [];
    renderStats();
    renderTable();
  }

  function todayYmd() {
    var d = new Date();
    var m = d.getMonth() + 1;
    var day = d.getDate();
    return (
      d.getFullYear() +
      "-" +
      (m < 10 ? "0" : "") +
      m +
      "-" +
      (day < 10 ? "0" : "") +
      day
    );
  }

  function updatePurchaseTotal() {
    var qtyVal = Number($("editPurchaseQty") && $("editPurchaseQty").value);
    var cost = Number($("editPurchaseCost") && $("editPurchaseCost").value);
    var total = qtyVal > 0 && cost >= 0 ? qtyVal * cost : 0;
    if ($("editPurchaseTotal")) $("editPurchaseTotal").textContent = formatZar(total);
  }

  function renderPurchaseHistory(rows) {
    var tbody = $("purchaseHistoryBody");
    if (!tbody) return;
    if (!rows || !rows.length) {
      tbody.innerHTML = RootzLayout.emptyRow(4, {
        icon: "truck",
        title: "No purchases yet",
        message: "Record a restock and the purchase history will show here.",
      });
      return;
    }
    tbody.innerHTML = rows
      .map(function (row) {
        return (
          "<tr><td>" +
          (row.PurchaseDate || "—") +
          "</td><td>" +
          row.Quantity +
          "</td><td>" +
          formatZar(row.UnitCost) +
          "</td><td>" +
          formatZar(row.TotalCost) +
          "</td></tr>"
        );
      })
      .join("");
  }

  async function loadPurchaseHistory(productId) {
    if (!RootzData.getProductPurchaseHistory) {
      renderPurchaseHistory([]);
      return;
    }
    try {
      var rows = await RootzData.getProductPurchaseHistory(productId);
      renderPurchaseHistory(rows);
    } catch (err) {
      console.error("getProductPurchaseHistory failed", err);
      renderPurchaseHistory([]);
    }
  }

  function openAdd() {
    setError("productError", "");
    $("formProduct").reset();
    $("productStock").value = "0";
    $("productMin").value = "5";
    modalProduct.show();
  }

  function openEdit(id) {
    console.log("inventory edit click handler fired", { id: id, idType: typeof id });
    try {
      var p = findProduct(id);
      if (!p) {
        console.error("inventory openEdit: no product for data-id", {
          id: id,
          idType: typeof id,
          productIds: cache.products.map(function (row) {
            return { ProductID: row.ProductID, type: typeof row.ProductID };
          }),
        });
        return;
      }
      setError("editError", "");
      if (!$("editId") || !$("editName") || !$("editCategory") || !$("editMin") || !$("editSelling") || !modalEdit) {
        console.error("inventory openEdit: edit modal field missing after column audit", {
          editId: !!$("editId"),
          editName: !!$("editName"),
          editCategory: !!$("editCategory"),
          editMin: !!$("editMin"),
          editSelling: !!$("editSelling"),
          modalEdit: !!modalEdit,
        });
        return;
      }
      $("editId").value = String(p.ProductID);
      $("editName").value = p.ProductName || "";
      setSelectValue($("editCategory"), p.Category === "Haircare" ? "Hair Care" : p.Category);
      if ($("editSupplier")) $("editSupplier").value = p.Supplier || "";
      $("editMin").value = p.MinStockLevel;
      if ($("editCost")) $("editCost").value = unitCost(p);
      $("editSelling").value = unitPrice(p);
      if ($("editPurchaseQty")) $("editPurchaseQty").value = "";
      if ($("editPurchaseCost")) $("editPurchaseCost").value = "";
      if ($("editPurchaseDate")) $("editPurchaseDate").value = todayYmd();
      if ($("editDeductQty")) $("editDeductQty").value = "";
      if ($("editQtyHint")) {
        $("editQtyHint").textContent = "On hand: " + qty(p) + " (reorder at " + p.MinStockLevel + ")";
      }
      updatePurchaseTotal();
      renderPurchaseHistory([]);
      loadPurchaseHistory(p.ProductID);
      modalEdit.show();
    } catch (err) {
      console.error("inventory openEdit failed", {
        table: "INVENTORY",
        column: "ProductID",
        id: id,
        message: err && err.message,
        stack: err && err.stack,
        error: err,
      });
    }
  }

  function openDiscontinue(id) {
    console.log("inventory delete/discontinue click handler fired", { id: id, idType: typeof id });
    try {
      var p = findProduct(id);
      if (!p) {
        console.error("inventory openDiscontinue: no product for data-id", {
          id: id,
          idType: typeof id,
          productIds: cache.products.map(function (row) {
            return { ProductID: row.ProductID, type: typeof row.ProductID };
          }),
        });
        return;
      }
      setError("discontinueError", "");
      if (!$("discontinueId") || !$("discontinueSummary") || !modalDiscontinue) {
        console.error("inventory openDiscontinue: modal field missing", {
          discontinueId: !!$("discontinueId"),
          discontinueSummary: !!$("discontinueSummary"),
          modalDiscontinue: !!modalDiscontinue,
        });
        return;
      }
      $("discontinueId").value = String(p.ProductID);
      $("discontinueSummary").textContent =
        "Discontinue " + p.ProductName + "? It will be hidden from the active inventory list.";
      modalDiscontinue.show();
    } catch (err) {
      console.error("inventory openDiscontinue failed", {
        table: "INVENTORY",
        column: "ProductID",
        id: id,
        message: err && err.message,
        stack: err && err.stack,
        error: err,
      });
    }
  }

  async function onAdd(event) {
    event.preventDefault();
    setError("productError", "");
    var selling = Number($("productSelling").value);
    try {
      await RootzLayout.withBusy(RootzLayout.submitButton(event), async function () {
        var created = await RootzData.createProduct({
          ProductName: $("productName").value,
          Category: $("productCategory").value,
          Supplier: $("productSupplier") ? $("productSupplier").value : "",
          StockLevel: Number($("productStock").value),
          MinStockLevel: Number($("productMin").value),
          UnitCost: $("productCost") ? Number($("productCost").value) : 0,
          UnitPrice: selling,
        });
        modalProduct.hide();
        await refresh();
        showAlert(created.ProductName + " was added to inventory.", "success");
      }, "Processing...");
    } catch (err) {
      setError("productError", err.message || String(err));
    }
  }

  async function onEdit(event) {
    event.preventDefault();
    setError("editError", "");
    var selling = Number($("editSelling").value);
    try {
      await RootzLayout.withBusy(RootzLayout.submitButton(event), async function () {
        await RootzData.updateProduct($("editId").value, {
          ProductName: $("editName").value,
          Category: $("editCategory").value,
          Supplier: $("editSupplier") ? $("editSupplier").value : "",
          MinStockLevel: Number($("editMin").value),
          UnitCost: $("editCost") ? Number($("editCost").value) : 0,
          UnitPrice: selling,
        });
        modalEdit.hide();
        await refresh();
        showAlert("Product updated.", "success");
      }, "Processing...");
    } catch (err) {
      console.error("inventory onEdit / updateProduct failed", {
        table: "INVENTORY",
        columns: ["ProductName", "Category", "Supplier", "MinStockLevel", "UnitCost", "UnitPrice"],
        ProductID: $("editId") && $("editId").value,
        message: err && err.message,
        stack: err && err.stack,
        error: err,
      });
      setError("editError", err.message || String(err));
    }
  }

  async function onEditRestock() {
    setError("editError", "");
    var qtyAdd = Number($("editPurchaseQty").value);
    var unitCost = Number($("editPurchaseCost").value);
    var purchaseDate = $("editPurchaseDate") && $("editPurchaseDate").value;
    if (!qtyAdd || qtyAdd <= 0) {
      setError("editError", "Quantity purchased must be greater than zero.");
      return;
    }
    if ($("editPurchaseCost").value === "" || isNaN(unitCost) || unitCost < 0) {
      setError("editError", "Unit cost is required and cannot be negative.");
      return;
    }
    if (!purchaseDate) {
      setError("editError", "Purchase date is required.");
      return;
    }
    try {
      await RootzLayout.withBusy($("btnEditRestock"), async function () {
      var result = await RootzData.restockProduct($("editId").value, {
        Quantity: qtyAdd,
        UnitCost: unitCost,
        PurchaseDate: purchaseDate,
      });
      var product = result.product || result;
      await refresh();
      if ($("editQtyHint")) {
        $("editQtyHint").textContent =
          "On hand: " + qty(product) + " (reorder at " + product.MinStockLevel + ")";
      }
      $("editPurchaseQty").value = "";
      $("editPurchaseCost").value = "";
      $("editPurchaseDate").value = todayYmd();
      updatePurchaseTotal();
      await loadPurchaseHistory(product.ProductID);
      showAlert(
        product.ProductName +
          " purchase recorded. Quantity is now " +
          qty(product) +
          ".",
        "success"
      );
      }, "Processing...");
    } catch (err) {
      setError("editError", err.message || String(err));
    }
  }

  async function onEditDeduct() {
    setError("editError", "");
    var id = $("editId").value;
    var take = Number($("editDeductQty").value);
    var product = findProduct(id);
    if (!take || take <= 0) {
      setError("editError", "Quantity to deduct must be greater than zero.");
      return;
    }
    if (product && qty(product) - take < 0) {
      setError(
        "editError",
        "Cannot deduct " +
          take +
          " — only " +
          qty(product) +
          " on hand. Prompt a stock recount instead of going negative."
      );
      return;
    }
    try {
      await RootzLayout.withBusy($("btnEditDeduct"), async function () {
        var updated = await RootzData.deductStock(id, take);
        await refresh();
        $("editQtyHint").textContent =
          "On hand: " + qty(updated) + " (reorder at " + updated.MinStockLevel + ")";
        $("editDeductQty").value = "";
        showAlert(
          updated.ProductName + " deducted. Quantity is now " + qty(updated) + ".",
          isLow(updated) ? "warning" : "success"
        );
      }, "Processing...");
    } catch (err) {
      setError("editError", err.message || String(err));
    }
  }

  async function onDiscontinue(event) {
    event.preventDefault();
    setError("discontinueError", "");
    try {
      await RootzLayout.withBusy(RootzLayout.submitButton(event), async function () {
        var product = await RootzData.discontinueProduct($("discontinueId").value);
        modalDiscontinue.hide();
        await refresh();
        showAlert(product.ProductName + " was discontinued.", "success");
      }, "Processing...");
    } catch (err) {
      console.error("inventory onDiscontinue / discontinueProduct failed", {
        table: "INVENTORY",
        column: "IsActive",
        ProductID: $("discontinueId") && $("discontinueId").value,
        message: err && err.message,
        stack: err && err.stack,
        error: err,
      });
      setError("discontinueError", err.message || String(err));
    }
  }

  document.addEventListener("DOMContentLoaded", function () {
    RootzLayout.init(["Owner", "Assistant"])
      .then(async function (user) {
        if (!user) return;

        modalProduct = new bootstrap.Modal($("modalProduct"));
        modalEdit = new bootstrap.Modal($("modalEdit"));
        modalDiscontinue = new bootstrap.Modal($("modalDiscontinue"));

        try {
          await refresh();
        } catch (loadErr) {
          console.error("inventory list load failed", {
            table: "INVENTORY",
            select: "*",
            message: loadErr && loadErr.message,
            stack: loadErr && loadErr.stack,
            error: loadErr,
          });
          showLoadError(loadErr.message || "Could not load inventory from INVENTORY.");
        }
        RootzLayout.setPageLoading(false);

        $("productSearch").addEventListener("input", renderTable);
        $("filterCategory").addEventListener("change", renderTable);
        $("filterLowOnly").addEventListener("change", renderTable);
        document.querySelectorAll("[data-inv-filter]").forEach(function (card) {
          card.addEventListener("click", function (event) {
            event.preventDefault();
            applyInventoryFilter(card.getAttribute("data-inv-filter"));
          });
        });
        if (window.location.hash === "#low-stock") applyInventoryFilter("low");
        $("btnAddProduct").addEventListener("click", openAdd);
        $("formProduct").addEventListener("submit", onAdd);
        $("formEdit").addEventListener("submit", onEdit);
        $("formDiscontinue").addEventListener("submit", onDiscontinue);
        $("btnEditRestock").addEventListener("click", onEditRestock);
        $("btnEditDeduct").addEventListener("click", onEditDeduct);
        if ($("editPurchaseQty")) $("editPurchaseQty").addEventListener("input", updatePurchaseTotal);
        if ($("editPurchaseCost")) $("editPurchaseCost").addEventListener("input", updatePurchaseTotal);
        $("inventoryBody").addEventListener("click", function (event) {
          var btn = event.target.closest("[data-action]");
          if (!btn) return;
          var id = btn.getAttribute("data-id");
          var action = btn.getAttribute("data-action");
          console.log("inventory row action click", {
            action: action,
            ProductID: id,
            idType: typeof id,
          });
          if (action === "edit") openEdit(id);
          if (action === "discontinue") openDiscontinue(id);
        });
      })
      .catch(function (err) {
        RootzLayout.setPageLoading(false);
        console.error("inventory RootzLayout.init failed", err);
        showLoadError(err.message || "Could not load inventory.");
      });
  });
})();
