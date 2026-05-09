const app = (function() {
	const APP_VERSION = "v63";

	let post = {};
	let currentlySelectedPanelIndex = -1;
	let exportMaxMm = 175;

	const EXPORT_MAX_MM_KEY = "d3signcreator_exportMaxMm";
	const EXPORT_MAX_MM_LEGACY_KEY = "signmaker_exportMaxMm";

	function loadExportMaxMm() {
		try {
			const raw =
				window.localStorage.getItem(EXPORT_MAX_MM_KEY) ??
				window.localStorage.getItem(EXPORT_MAX_MM_LEGACY_KEY);
			const n = Number(raw);
			return Number.isFinite(n) && n > 0 ? n : 175;
		} catch {
			return 175;
		}
	}
	function saveExportMaxMm(n) {
		try {
			window.localStorage.setItem(EXPORT_MAX_MM_KEY, String(n));
			window.localStorage.removeItem(EXPORT_MAX_MM_LEGACY_KEY);
		} catch { /* ignore */ }
	}

	/**
	 * Initialize the application.
	 */
	const init = function() {
		const verEl = document.getElementById("appVersion");
		if (verEl) verEl.textContent = `main.js ${APP_VERSION}`;

		// Create the post on which to place panels
		// (We still use the Post model as a panels container, but poles are no longer
		// shown in the preview UI.)
		post = new Post(Post.prototype.polePositions[0]);

		// Populate color options
		const colorSelectElmt = document.getElementById("panelColor");
		for (const color in lib.colors) {
			lib.appendOption(colorSelectElmt, color, {text : color});
		}
		const cornerTypeSelectElmt = document.getElementById("panelCorner");
		for (const corner of Panel.prototype.cornerType) {
			lib.appendOption(cornerTypeSelectElmt, corner, {selected : (corner == "Round")});
		}

		// Populate exit tab position options
		const exitTabPositionSelectElmt = document.getElementById("exitTabPosition");
		for (const position of ExitTab.prototype.positions) {
			lib.appendOption(exitTabPositionSelectElmt, position, {selected : (position == "Right")});
		}

		// Populate exit tab width options
		const exitTabWidthSelectElmt = document.getElementById("exitTabWidth");
		for (const width of ExitTab.prototype.widths) {
			lib.appendOption(exitTabWidthSelectElmt, width, {selected : (width == "Narrow")});
		}

		// Populate the shield position options
		const shieldPositionsSelectElmt = document.getElementById("shieldsPosition");
		for (const position of Sign.prototype.shieldPositions) {
			lib.appendOption(shieldPositionsSelectElmt, position, {selected : (position == "Above")});
		}

		// Populate the guide arrow options
		const guideArrowSelectElmt = document.getElementById("guideArrow");
		for (const guideArrow of Sign.prototype.guideArrows) {
			lib.appendOption(guideArrowSelectElmt, guideArrow);
		}
		// Populate the other symbol options
		const otherSymbolSelectElement = document.getElementById("otherSymbol");
		for (const otherSymbol of Sign.prototype.otherSymbols) {
			lib.appendOption(otherSymbolSelectElement, otherSymbol);
		}

		// Populate sign type options (default: city distances)
		const signTypeElmt = document.getElementById("signType");
		lib.appendOption(signTypeElmt, "city_distances", { text: "City Distances", selected: true });
		lib.appendOption(signTypeElmt, "guide", { text: "Guide Sign" });

		// Export/preview max size (mm) — used by both preview scaling and 3D export.
		exportMaxMm = loadExportMaxMm();
		const exportMaxEl = document.getElementById("exportMaxMm");
		if (exportMaxEl) exportMaxEl.value = String(exportMaxMm);

		newPanel();
	};

	/**
	 * Create a new panel and add it to the post.
	 *   Set the currently selected panel for editing to the new panel.
	 *   Update the form to reflect the new panel.
	 *   Redraw the page.
	 */
	const newPanel = function() {
		post.newPanel();
		currentlySelectedPanelIndex = post.panels.length - 1;
		updateForm();
		redraw();
	};

	/**
	 * Duplicate the currently selected panel.
	 *   Set the currently selected panel for editing to the newly duplicated panel.
	 *   Update the form to reflect the new panel.
	 *   Redraw the page.
	 */
	const duplicatePanel = function() {
		post.duplicatePanel(currentlySelectedPanelIndex);
		currentlySelectedPanelIndex++;
		updateForm();
		redraw();
	};

	/**
	 * Delete the currently selected panel.
	 *   Set the currently selected panel for editing to the panel ahead of the deleted panel.
	 *   Update the form to reflect the newly selected panel.
	 *   Redraw the page.
	 */
	const deletePanel = function() {
		post.deletePanel(currentlySelectedPanelIndex);
		if (currentlySelectedPanelIndex > 0) {
			currentlySelectedPanelIndex--;
		}
		if (post.panels.length == 0) {
			newPanel();
		} else {
			updateForm();
			redraw();
		}
	};

	/**
	 * Shift the currently selected panel left.
	 *   Set the currently selected panel for editing to the new index.
	 *   Redraw the page.
	 */
	const shiftLeft = function() {
		currentlySelectedPanelIndex = post.shiftLeft(currentlySelectedPanelIndex);
		document.getElementById("panelEditing").selectedIndex = currentlySelectedPanelIndex;
		redraw();
	};

	/**
	 * Shift the currently selected panel right.
	 *   Set the currently selected panel for editing to the new index.
	 *   Redraw the page.
	 */
	const shiftRight = function() {
		currentlySelectedPanelIndex = post.shiftRight(currentlySelectedPanelIndex);
		document.getElementById("panelEditing").selectedIndex = currentlySelectedPanelIndex;
		redraw();
	};

	/**
	 * Change the current panel being edited.
	 *   Update the form to reflect the newly selected panel.
	 */
	const changeEditingPanel = function() {
		currentlySelectedPanelIndex = Number(document.getElementById("panelEditing").value);
		updateForm();
	};

	/**
	 * Add a new shield to the current panel's sign.
	 *   Update the shield subform with the new shield.
	 */
	const newShield = function() {
		const sign = post.panels[currentlySelectedPanelIndex].sign;
		sign.newShield();
		updateShieldSubform();
		redraw();
	};

	const renderDistanceRowsEditor = function(sign) {
		const container = document.getElementById("distanceRowsContainer");
		if (!container) return;
		lib.clearChildren(container);
		const rows = Array.isArray(sign.distanceRows) ? sign.distanceRows : [];
		for (let i = 0; i < rows.length; i++) {
			const r = rows[i] || {};
			const rowEl = document.createElement("div");
			rowEl.className = "distanceEditorRow";

			const cityEl = document.createElement("input");
			cityEl.type = "text";
			cityEl.placeholder = "City, ST";
			cityEl.value = r.label || "";
			cityEl.dataset.rowIndex = String(i);
			cityEl.dataset.field = "label";
			cityEl.addEventListener("change", readForm);
			rowEl.appendChild(cityEl);

			const milesEl = document.createElement("input");
			milesEl.type = "number";
			milesEl.placeholder = "Miles";
			milesEl.min = "0";
			milesEl.value = (r.miles != null ? String(r.miles) : "");
			milesEl.dataset.rowIndex = String(i);
			milesEl.dataset.field = "miles";
			milesEl.addEventListener("change", readForm);
			rowEl.appendChild(milesEl);

			const delEl = document.createElement("input");
			delEl.type = "button";
			delEl.value = "Delete";
			delEl.dataset.rowIndex = String(i);
			delEl.addEventListener("click", function() {
				const sign = post.panels[currentlySelectedPanelIndex].sign;
				const idx = Number(this.dataset.rowIndex);
				if (!Number.isFinite(idx)) return;
				sign.distanceRows = (sign.distanceRows || []).filter((_, j) => j !== idx);
				// Do NOT call readForm() here — it would re-read the stale DOM inputs
				// (which still have all rows) and overwrite the deletion.
				// Re-render the form first (so inputs match the new array), then redraw.
				updateForm();
				redraw();
			});
			rowEl.appendChild(delEl);

			container.appendChild(rowEl);
		}
	};

	const addDistanceRow = function() {
		const sign = post.panels[currentlySelectedPanelIndex].sign;
		if (!Array.isArray(sign.distanceRows)) sign.distanceRows = [];
		sign.distanceRows.push({ label: "", miles: "" });
		updateForm();
		redraw();
	};

	const sortDistanceRowsByMiles = function() {
		const sign = post.panels[currentlySelectedPanelIndex].sign;
		// First sync any in-progress edits from the inputs into the model.
		readForm();
		if (!Array.isArray(sign.distanceRows) || sign.distanceRows.length === 0) return;

		sign.distanceRows = sign.distanceRows
			.map((r, idx) => ({
				label: (r && r.label) ? String(r.label) : "",
				miles: (r && r.miles != null) ? String(r.miles) : "",
				_idx: idx
			}))
			.sort((a, b) => {
				const am = Number(String(a.miles).replace(/[^\d]/g, "")) || 0;
				const bm = Number(String(b.miles).replace(/[^\d]/g, "")) || 0;
				if (am !== bm) return am - bm;
				// Stable tie-breaker to avoid surprising shuffles.
				return a._idx - b._idx;
			})
			.map((r) => ({ label: r.label, miles: r.miles }));

		sign.controlText = sign.distanceRows.map((r) => `${r.label} ${r.miles}`).join("\n");
		updateForm();
		redraw();
	};

	/**
	 * Delete a shield to the current panel's sign.
	 *   Update the shield subform with the new shield.
	 */
	const deleteShield = function() {
		const sign = post.panels[currentlySelectedPanelIndex].sign;
		sign.deleteShield(this.dataset.shieldIndex);
		updateShieldSubform();
		redraw();
	};

	/**
	 * Read the form and update the currently selected panel with the new values.
	 *   Redraw the page.
	 */
	const applyTemplateVisibility = function(signType) {
		const isDistances = (signType === "city_distances");
		const guideFields = document.getElementById("guideFields");
		const distanceFields = document.getElementById("distanceFields");
		if (guideFields) guideFields.style.display = isDistances ? "none" : "block";
		if (distanceFields) distanceFields.style.display = isDistances ? "block" : "none";
	};

	const applySignTypeExampleSettings = function(panel, signType) {
		if (!panel || !panel.sign) return;

		if (signType === "city_distances") {
			// Hide/clear guide-only affordances for this template (kept in model, but blank).
			panel.exitTab.number = "";
			panel.exitTab.width = "Narrow";
			panel.exitTab.position = "Right";

			panel.sign.guideArrow = "None";
			panel.sign.guideArrowLanes = 1;
			panel.sign.otherSymbol = "None";
			panel.sign.oSNum = "";
			panel.sign.actionMessage = "";
			panel.sign.shieldPosition = "Above";

			panel.sign.distanceRows = [
				{ label: "Kansas City", miles: "1255" },
				{ label: "Hillsboro", miles: "1420" },
				{ label: "Las Vegas", miles: "2325" },
				{ label: "Reno", miles: "2766" }
			];
			panel.sign.controlText = panel.sign.distanceRows.map((r) => `${r.label} ${r.miles}`).join("\n");
			return;
		}

		// Guide sign — blank scaffold from GuideTemplate (migrate features into guideTemplate.js).
		GuideTemplate.applyBlankGuide(panel);
	};

	/**
	 * Populate the current panel with a guide-sign demo: exit tab, multi-line cities,
	 * multiple shields (with TO / banners / junction), shield backs, EXIT ONLY lane arrows,
	 * action-message strip, and Quebec-style bottom symbol — covers guide-only affordances.
	 */
	const loadGuideShowcase = function() {
		const panel = post.panels[currentlySelectedPanelIndex];
		if (!panel || !panel.sign) return;

		panel.sign.signType = "guide";
		panel.sign.distanceRows = [];
		panel.sign.controlText = "Kansas City\nJoplin\nSpringfield";
		panel.exitTab.number = "Exit 24B";
		panel.exitTab.width = "Wide";
		panel.exitTab.position = "Center";
		panel.sign.shieldPosition = "Above";
		panel.sign.shieldBacks = true;
		panel.sign.shields = [
			new Shield({ type: "I-", routeNumber: "70", to: true, bannerType: "North", bannerPosition: "Above" }),
			new Shield({ type: "US", routeNumber: "54", bannerType: "Jct", bannerPosition: "Above" }),
			new Shield({ type: "MO", routeNumber: "13", bannerType: "None", bannerPosition: "Above" })
		];
		panel.sign.guideArrow = "Exit Only";
		panel.sign.guideArrowLanes = 3;
		panel.sign.otherSymbol = "Quebec-Style Exit Marker";
		panel.sign.oSNum = "327";
		panel.sign.actionMessage = "NEXT EXIT 2 MI";

		applyTemplateVisibility("guide");
		updateShieldSubform();
		updateForm();
		redraw();
	};

	const readForm = function() {
		const form = document.forms[0];
		const panel = post.panels[currentlySelectedPanelIndex];

		const prevType = panel.sign.signType || "city_distances";

		// Exit Tab
		panel.color = form["panelColor"].value;
		panel.corner = form["panelCorner"].value;
		// Export max size (mm)
		const maxMm = Number(form["exportMaxMm"]?.value || exportMaxMm);
		if (Number.isFinite(maxMm) && maxMm >= 10 && maxMm <= 5000) {
			exportMaxMm = maxMm;
			saveExportMaxMm(exportMaxMm);
		}
		// Mounting (panel-level)
		panel.screwHolesEnabled = !!form["screwHolesEnabled"]?.checked;
		panel.exitTab.number = form["exitNumber"].value;
		panel.exitTab.width = form["exitTabWidth"].value;
		panel.exitTab.position = form["exitTabPosition"].value;

		// Sign
		panel.sign.signType = form["signType"].value || "city_distances";
		applyTemplateVisibility(panel.sign.signType);
		if (panel.sign.signType !== prevType) {
			applySignTypeExampleSettings(panel, panel.sign.signType);
			updateForm();
			redraw();
			return;
		}
		if (panel.sign.signType === "city_distances") {
			// If the editor hasn't rendered yet (e.g. immediately after switching sign
			// types), preserve existing rows and/or seed a default set.
			if (!Array.isArray(panel.sign.distanceRows)) panel.sign.distanceRows = [];
			if (panel.sign.distanceRows.length === 0) {
				panel.sign.distanceRows = [
					{ label: "Reno, NV", miles: "2766" },
					{ label: "Hillsboro, KS", miles: "1420" },
					{ label: "Kansas City, MO", miles: "1255" },
					{ label: "Las Vegas, NV", miles: "2325" }
				];
			}

			// Sync all rows from form inputs into the model — keep partially-filled rows
			// (label only or miles only) so the user can tab between fields without the
			// row disappearing.  computeCityDistancesLayout skips incomplete rows when
			// building the preview and 3MF export.
			const rows = [];
			const container = document.getElementById("distanceRowsContainer");
			const inputs = container ? Array.from(container.querySelectorAll("input[data-row-index]")) : [];
			if (inputs.length) {
				const byRow = new Map();
				for (const el of inputs) {
					const idx = Number(el.dataset.rowIndex);
					if (!Number.isFinite(idx)) continue;
					if (!byRow.has(idx)) byRow.set(idx, {});
					const obj = byRow.get(idx);
					if (el.dataset.field === "label") obj.label = el.value;
					if (el.dataset.field === "miles") obj.miles = el.value;
				}
				const maxIdx = byRow.size ? Math.max(...byRow.keys()) : -1;
				for (let i = 0; i <= maxIdx; i++) {
					const r = byRow.get(i) || {};
					rows.push({ label: (r.label || "").trim(), miles: String(r.miles || "").replace(/[^\d]/g, "") });
				}
			} else {
				for (const r of panel.sign.distanceRows) {
					rows.push({ label: (r.label || "").trim(), miles: String(r.miles || "").replace(/[^\d]/g, "") });
				}
			}
			panel.sign.distanceRows = rows;
			// Keep legacy controlText in sync (complete rows only).
			panel.sign.controlText = rows.filter((r) => r.label && r.miles).map((r) => `${r.label} ${r.miles}`).join("\n");
		} else {
			panel.sign.controlText = form["controlText"].value;
			panel.sign.distanceRows = [];
		}
		panel.sign.shieldPosition = form["shieldsPosition"].value;
		panel.sign.guideArrow = form["guideArrow"].value;
		panel.sign.guideArrowLanes = form["guideArrowLanes"].value;
		panel.sign.otherSymbol = form["otherSymbol"].value;
		panel.sign.oSNum = form["oSNum"].value;
		panel.sign.actionMessage = form["actionMessage"].value;
		panel.sign.actionMessage = panel.sign.actionMessage.replace("1/2", "½");
		panel.sign.actionMessage = panel.sign.actionMessage.replace("1/4", "¼");
		panel.sign.actionMessage = panel.sign.actionMessage.replace("3/4", "¾");

		// Shields
		panel.sign.shieldBacks = form["shieldBacks"].checked;
		for (let shieldIndex = 0, length = panel.sign.shields.length; shieldIndex < length; shieldIndex++) {
			panel.sign.shields[shieldIndex].type = document.getElementById(`shield${shieldIndex}_type`).value;
			panel.sign.shields[shieldIndex].routeNumber = document.getElementById(`shield${shieldIndex}_routeNumber`).value;
			panel.sign.shields[shieldIndex].to = document.getElementById(`shield${shieldIndex}_to`).checked;
			panel.sign.shields[shieldIndex].bannerType = document.getElementById(`shield${shieldIndex}_bannerType`).value;
			panel.sign.shields[shieldIndex].bannerPosition = document.getElementById(`shield${shieldIndex}_bannerPosition`).value;
		}

		// Other Symbols Extra
		if (panel.sign.otherSymbol != "None") {
			form["oSNum"].style.display = "block";
		} else {
			form["oSNum"].style.display = "none";
		}
		

		redraw();
	};

	/**
	 * Update the fields in the form to the values of the currently selected panel.
	 */
	const updateForm = function() {
		const editingPanelSelectElmt = document.getElementById("panelEditing");
		lib.clearChildren(editingPanelSelectElmt);
		for (let panelIndex = 0, panelsLength = post.panels.length; panelIndex < panelsLength; panelIndex++) {
			lib.appendOption(editingPanelSelectElmt, panelIndex, {selected : panelIndex == currentlySelectedPanelIndex, text : `Panel ${panelIndex + 1}`});
		}

		const panel = post.panels[currentlySelectedPanelIndex];
		// Export max size (mm)
		const exportMaxEl = document.getElementById("exportMaxMm");
		if (exportMaxEl) exportMaxEl.value = String(exportMaxMm);

		const panelColorSelectElmt = document.getElementById("panelColor");
		for (const option of panelColorSelectElmt.options) {
			if (option.value == panel.color) {
				option.selected = true;
				break;
			}
		}
		
		const panelCornerSelectElmt = document.getElementById("panelCorner");
		for (const option of panelCornerSelectElmt.options) {
			if (option.value == panel.corner) {
				option.selected = true;
				break;
			}
		}

		// Mounting (panel-level)
		const screwEnabledElmt = document.getElementById("screwHolesEnabled");
		if (screwEnabledElmt) screwEnabledElmt.checked = !!panel.screwHolesEnabled;

		const exitNumberElmt = document.getElementById("exitNumber");
		exitNumberElmt.value = panel.exitTab.number;

		const exitTabPositionSelectElmt = document.getElementById("exitTabPosition");
		for (const option of exitTabPositionSelectElmt.options) {
			if (option.value == panel.exitTab.position) {
				option.selected = true;
				break;
			}
		}

		const exitTabWidthSelectElmt = document.getElementById("exitTabWidth");
		for (const option of exitTabWidthSelectElmt.options) {
			if (option.value == panel.exitTab.width) {
				option.selected = true;
				break;
			}
		}

		// Sign type + template-specific fields visibility
		const signTypeElmt = document.getElementById("signType");
		for (const option of signTypeElmt.options) {
			if (option.value === (panel.sign.signType || "city_distances")) {
				option.selected = true;
				break;
			}
		}
		applyTemplateVisibility(panel.sign.signType || "city_distances");

		const controlTextElmt = document.getElementById("controlText");
		const isDistances = (panel.sign.signType === "city_distances");

		// Shields are guide-only UI.
		if (!isDistances) {
			updateShieldSubform();
			const shieldPositionsSelectElmt = document.getElementById("shieldsPosition");
			for (const option of shieldPositionsSelectElmt.options) {
				if (option.value == panel.sign.shieldPosition) {
					option.selected = true;
					break;
				}
			}
			const shieldBacksElmt = document.getElementById("shieldBacks");
			shieldBacksElmt.checked = panel.sign.shieldBacks;
		}

		controlTextElmt.value = panel.sign.controlText;
		if (isDistances) {
			// Ensure we have some starter rows.
			if (!Array.isArray(panel.sign.distanceRows) || panel.sign.distanceRows.length === 0) {
				panel.sign.distanceRows = [
					{ label: "Reno, NV", miles: "2766" },
					{ label: "Hillsboro, KS", miles: "1420" },
					{ label: "Kansas City, MO", miles: "1255" },
					{ label: "Las Vegas, NV", miles: "2325" }
				];
				panel.sign.controlText = panel.sign.distanceRows.map((r) => `${r.label} ${r.miles}`).join("\n");
			}
			renderDistanceRowsEditor(panel.sign);
		}

		const guideArrowSelectElmt = document.getElementById("guideArrow");
		for (const option of guideArrowSelectElmt.options) {
			if (option.value == panel.sign.guideArrow) {
				option.selected = true;
				break;
			}
		}

		const guideArrowLanesElmt = document.getElementById("guideArrowLanes");
		guideArrowLanesElmt.value = panel.sign.guideArrowLanes;

		const otherSymbolSelectElement = document.getElementById("otherSymbol");
		for (const option of otherSymbolSelectElement.options) {
			if (option.value == panel.sign.otherSymbol) {
				option.selected = true;
				break;
			}
		}

		const oSNumElmt = document.getElementById("oSNum");
		oSNumElmt.value = panel.sign.oSNum;

		const actionMessageElmt = document.getElementById("actionMessage");
		actionMessageElmt.value = panel.sign.actionMessage;
	};

	/**
	 * Update the fields in the form relating to shields to the values of the currently selected panel.
	 */
	const updateShieldSubform = function() {
		const shieldsContainerElmt = document.getElementById("shields");
		lib.clearChildren(shieldsContainerElmt);

		const shields = post.panels[currentlySelectedPanelIndex].sign.shields;

		for (let shieldIndex = 0, length = shields.length; shieldIndex < length; shieldIndex++) {
			const rowContainerElmt = document.createElement("div");

			const toCheckElmt = document.createElement("input");
			toCheckElmt.type = "checkbox";
			toCheckElmt.id = `shield${shieldIndex}_to`;
			toCheckElmt.name = `shield${shieldIndex}_to`;
			toCheckElmt.checked = shields[shieldIndex].to;
			toCheckElmt.addEventListener("change", readForm);
			rowContainerElmt.appendChild(toCheckElmt);

			const toCheckLabelElmt = document.createElement("label");
			toCheckLabelElmt.setAttribute("for", `shield${shieldIndex}_to`);
			toCheckLabelElmt.appendChild(document.createTextNode(" TO "));
			rowContainerElmt.appendChild(toCheckLabelElmt);

			// Populate shield options
			const typeSelectElmt = document.createElement("select");
			for (const type in Shield.prototype.types) {
				lib.appendOption(typeSelectElmt, Shield.prototype.types[type], {selected : (shields[shieldIndex].type == Shield.prototype.types[type]), text : type});
			}
			typeSelectElmt.id = `shield${shieldIndex}_type`;
			typeSelectElmt.addEventListener("change", readForm);
			rowContainerElmt.appendChild(typeSelectElmt);

			const routeNumberElmt = document.createElement("input");
			routeNumberElmt.type = "text";
			routeNumberElmt.id = `shield${shieldIndex}_routeNumber`;
			routeNumberElmt.placeholder = "00";
			routeNumberElmt.value = shields[shieldIndex].routeNumber;
			routeNumberElmt.addEventListener("change", readForm);
			rowContainerElmt.appendChild(routeNumberElmt);

			// Populate banner type options
			const bannerTypeSelectElmt = document.createElement("select");
			for (const bannerType of Shield.prototype.bannerTypes) {
				lib.appendOption(bannerTypeSelectElmt, bannerType, {selected : (shields[shieldIndex].bannerType == bannerType)});
			}
			bannerTypeSelectElmt.id = `shield${shieldIndex}_bannerType`;
			bannerTypeSelectElmt.addEventListener("change", readForm);
			rowContainerElmt.appendChild(bannerTypeSelectElmt);

			// Populate banner position options
			const bannerPositionSelectElmt = document.createElement("select");
			for (const bannerPosition of Shield.prototype.bannerPositions) {
				lib.appendOption(bannerPositionSelectElmt, bannerPosition, {selected : (shields[shieldIndex].bannerPosition == bannerPosition)});
			}
			bannerPositionSelectElmt.id = `shield${shieldIndex}_bannerPosition`;
			bannerPositionSelectElmt.addEventListener("change", readForm);
			rowContainerElmt.appendChild(bannerPositionSelectElmt);

			const deleteElmt = document.createElement("input");
			deleteElmt.type = "button";
			deleteElmt.value = "Delete";
			deleteElmt.dataset.shieldIndex = shieldIndex;
			deleteElmt.addEventListener("click", deleteShield);
			rowContainerElmt.appendChild(deleteElmt);

			shieldsContainerElmt.appendChild(rowContainerElmt);
		}
	};

	/**
	 * Redraw the panels on the post.
	 */
	function executeIfFileExist(src) {
		var request = new XMLHttpRequest(); 
		var result = 0; 
		request.open('GET', src, false);
		request.onreadystatechange = function(){
			if (request.readyState === 4){
				if (request.status === 404) {  
				} 
				
			}
			result = request.status;
		};
		request.send();
		return result;
	}
	function syncSvgPreviewChrome(panel) {
		const wrap = document.getElementById("svgPreviewWrap");
		if (!wrap || !panel) return;

		const maxEl = document.getElementById("svgPreviewMaxMmLabel");
		const idxEl = document.getElementById("svgPreviewPanelIndexLabel");
		const colorEl = document.getElementById("svgPreviewColorLabel");
		const cornerEl = document.getElementById("svgPreviewCornerLabel");
		const screwEl = document.getElementById("svgPreviewScrewLabel");
		const typeEl = document.getElementById("svgPreviewSignTypeLabel");
		const guideSec = document.getElementById("svgPreviewGuideDemoSection");
		const citySec = document.getElementById("svgPreviewCitySection");

		if (maxEl) maxEl.textContent = String(exportMaxMm ?? "");
		const n = post.panels.length;
		const i = currentlySelectedPanelIndex;
		if (idxEl) idxEl.textContent = n ? `${i + 1} / ${n}` : "—";
		if (colorEl) colorEl.textContent = panel.color || "—";
		if (cornerEl) cornerEl.textContent = panel.corner || "—";
		if (screwEl) screwEl.textContent = panel.screwHolesEnabled ? "On" : "Off";

		const st = panel.sign?.signType || "city_distances";
		if (typeEl) {
			typeEl.textContent = st === "city_distances" ? "City Distances" : "Guide Sign";
		}
		if (guideSec) guideSec.style.display = st === "guide" ? "block" : "none";
		if (citySec) citySec.style.display = st === "city_distances" ? "block" : "none";
	}

	const redraw = function() {
		const panelContainerElmt = document.getElementById("panelContainer");
		const svgPanelContainerElmt = document.getElementById("svgPanelContainer");
		const svgPreviewWrapElmt = document.getElementById("svgPreviewWrap");

		// SVG-only preview: keep HTML layout off-screen for sizing/metrics (do not use display:none).
		if (panelContainerElmt) {
			panelContainerElmt.style.display = "flex";
			panelContainerElmt.style.position = "absolute";
			panelContainerElmt.style.left = "-10000px";
			panelContainerElmt.style.top = "0";
			panelContainerElmt.style.visibility = "hidden";
		}
		if (svgPreviewWrapElmt) svgPreviewWrapElmt.style.display = "block";

		lib.clearChildren(panelContainerElmt);
		if (svgPanelContainerElmt) svgPanelContainerElmt.innerHTML = "";
		// Reset zoom; we'll re-compute after first sign renders.
		panelContainerElmt.style.zoom = "";
		for (const panel of post.panels) {
			const panelElmt = document.createElement("div");
			panelElmt.className = `panel ${panel.color.toLowerCase()} ${panel.corner.toLowerCase()}`;

			const exitTabCont = document.createElement("div");
			exitTabCont.className = `exitTabContainer ${panel.exitTab.position.toLowerCase()} ${panel.exitTab.width.toLowerCase()}`;
			panelElmt.appendChild(exitTabCont);

			const exitTabElmt = document.createElement("div");
			exitTabElmt.className = `exitTab ${panel.exitTab.position.toLowerCase()} ${panel.exitTab.width.toLowerCase()}`;
			exitTabCont.appendChild(exitTabElmt);

			const signCont = document.createElement("div");
			signCont.className = `signContainer exit-${panel.exitTab.width.toLowerCase()} exit-${panel.exitTab.position.toLowerCase()}`;
			panelElmt.appendChild(signCont);
			const signElmt = document.createElement("div");
			signElmt.className = `sign exit-${panel.exitTab.width.toLowerCase()} exit-${panel.exitTab.position.toLowerCase()}`;
			signCont.appendChild(signElmt);

			const sideLeftArrowElmt = document.createElement("div");
			sideLeftArrowElmt.className = "sideLeftArrow";
			sideLeftArrowElmt.appendChild(document.createTextNode(lib.specialCharacters.sideLeftArrow));
			signElmt.appendChild(sideLeftArrowElmt);

			const signContentContainerElmt = document.createElement("div");
			signContentContainerElmt.className = `signContentContainer shieldPosition${panel.sign.shieldPosition}`;
			signElmt.appendChild(signContentContainerElmt);

			const shieldsContainerElmt = document.createElement("div");
			shieldsContainerElmt.className = `shieldsContainer ${panel.sign.shieldBacks ? "shieldBacks" : ""}`;
			signContentContainerElmt.appendChild(shieldsContainerElmt);

			// Use a <div> so we can render structured content (distance rows) without
			// invalid nesting (block elements inside <p>), which breaks layout.
			const controlTextElmt = document.createElement("div");
			const isDistances = (panel.sign.signType === "city_distances");
			controlTextElmt.className = isDistances ? "controlText distanceList" : "controlText";
			signContentContainerElmt.appendChild(controlTextElmt);

			const sideRightArrowElmt = document.createElement("div");
			sideRightArrowElmt.className = "sideRightArrow";
			sideRightArrowElmt.appendChild(document.createTextNode(lib.specialCharacters.sideRightArrow));
			signElmt.appendChild(sideRightArrowElmt);

			// Screw hole preview markers (simple black circles).
			// Positioned in pixels based on the rendered sign size.
			if (panel.screwHolesEnabled) {
				// Defer to next frame so layout has settled and getBoundingClientRect is accurate.
				requestAnimationFrame(() => {
					// Clear any existing markers on this sign element.
					Array.from(signElmt.querySelectorAll(".screwHole")).forEach((n) => n.remove());
					const r = signElmt.getBoundingClientRect();
					if (!r.width || !r.height) return;

					// True-size preview: derive pxPerMm from the configured max mm so the
					// hole markers match exported dimensions.
					const maxMm = Number.isFinite(Number(exportMaxMm)) ? Number(exportMaxMm) : 175;
					const pxPerMm = Math.max(r.width, r.height) / Math.max(10, maxMm);
					// Fixed "normal small screw" sizing (clearance for a #8 / M4-ish screw).
					const diaMm = 4.2;
					// How close to the outer edge we try to put hole centers (mm).
					// Smaller = closer to the white outline band.
					const insetMmEdge = 7.5;
					const insetPx = insetMmEdge * pxPerMm;
					const holeDiaPx = Math.max(0.5, diaMm * pxPerMm);
					const clearancePx = (diaMm / 2 + 6.0) * pxPerMm; // keep away from raised/text by ~6mm beyond hole radius

					const isWide = r.width >= r.height;
					const minX = insetPx;
					const minY = insetPx;
					const maxX = r.width - insetPx;
					const maxY = r.height - insetPx;

					// Compute a conservative "content bounds" box for raised/text areas inside the sign.
					// We'll avoid placing holes through this box (expanded by `clearancePx`).
					let content = null;
					// Only include actual visible content, NOT the full container (which often
					// spans the whole sign and would incorrectly block all placements).
					const contentEls = Array.from(signElmt.querySelectorAll(
						".streetName, .controlText, .shieldsContainer, .bannerShieldContainer, .guideArrows, .otherSymbols, .actionMessage"
					));
					for (const el of contentEls) {
						const b = el.getBoundingClientRect();
						if (!b.width || !b.height) continue;
						const left = b.left - r.left;
						const right = b.right - r.left;
						const top = b.top - r.top;
						const bottom = b.bottom - r.top;
						if (!content) content = { left, right, top, bottom };
						else {
							content.left = Math.min(content.left, left);
							content.right = Math.max(content.right, right);
							content.top = Math.min(content.top, top);
							content.bottom = Math.max(content.bottom, bottom);
						}
					}

					const clampLocal = (n, a, b) => Math.max(a, Math.min(b, n));

					function yBlockedByContent(y) {
						if (!content) return false;
						return (y >= (content.top - clearancePx)) && (y <= (content.bottom + clearancePx));
					}
					function xBlockedByContent(x) {
						if (!content) return false;
						return (x >= (content.left - clearancePx)) && (x <= (content.right + clearancePx));
					}

					const pts = [];
					// Two-hole centered pattern:
					// - Wide signs: left-center + right-center
					// - Tall signs: top-center + bottom-center
					if (isWide) {
						// Wide sign rule: ALWAYS vertically centered. If that intersects content,
						// we only try to push further outward horizontally (smaller inset),
						// never change y.
						const y = r.height / 2;
						// Desired symmetric inset.
						let inset = clampLocal(insetPx, holeDiaPx / 2 + 1, r.width / 2);

						if (content) {
							// If we don't have enough blank band, grow the sign's internal padding
							// so content moves inward and creates clearance.
							const bandLeft = content.left - clearancePx;
							const bandRight = (r.width - content.right) - clearancePx;
							const need = (diaMm / 2 + 6.0 + 1.0) * pxPerMm; // radius + clearance + 1mm buffer
							const short = need - Math.min(bandLeft, bandRight);
							if (short > 0) {
								const padL = Number.parseFloat(window.getComputedStyle(signContentContainerElmt).paddingLeft || "0") || 0;
								const padR = Number.parseFloat(window.getComputedStyle(signContentContainerElmt).paddingRight || "0") || 0;
								signContentContainerElmt.style.paddingLeft = `${padL + short}px`;
								signContentContainerElmt.style.paddingRight = `${padR + short}px`;
							}

							if (yBlockedByContent(y)) {
								// Compute how far we can push outward while staying outside content.
								const maxOut = Math.min(
									content.left - clearancePx,
									(r.width - content.right) - clearancePx
								);
								if (Number.isFinite(maxOut)) inset = Math.min(inset, clampLocal(maxOut, holeDiaPx / 2 + 1, r.width / 2));
							}
						}

						const xL = inset;
						const xR = r.width - inset;
						pts.push([xL, y], [xR, y]);
					} else {
						// Tall sign rule: ALWAYS horizontally centered. If that intersects content,
						// only push outward vertically (toward top/bottom), never change x.
						const x = r.width / 2;
						let inset = clampLocal(insetPx, holeDiaPx / 2 + 1, r.height / 2);

						if (content) {
							const bandTop = content.top - clearancePx;
							const bandBot = (r.height - content.bottom) - clearancePx;
							const need = (diaMm / 2 + 6.0 + 1.0) * pxPerMm;
							const short = need - Math.min(bandTop, bandBot);
							if (short > 0) {
								const padT = Number.parseFloat(window.getComputedStyle(signContentContainerElmt).paddingTop || "0") || 0;
								const padB = Number.parseFloat(window.getComputedStyle(signContentContainerElmt).paddingBottom || "0") || 0;
								signContentContainerElmt.style.paddingTop = `${padT + short}px`;
								signContentContainerElmt.style.paddingBottom = `${padB + short}px`;
							}

							if (xBlockedByContent(x)) {
								const maxOut = Math.min(
									content.top - clearancePx,
									(r.height - content.bottom) - clearancePx
								);
								if (Number.isFinite(maxOut)) inset = Math.min(inset, clampLocal(maxOut, holeDiaPx / 2 + 1, r.height / 2));
							}
						}

						const yT = inset;
						const yB = r.height - inset;
						pts.push([x, yT], [x, yB]);
					}

					for (const [x, y] of pts) {
						const el = document.createElement("div");
						el.className = "screwHole";
						el.style.width = `${holeDiaPx}px`;
						el.style.height = `${holeDiaPx}px`;
						el.style.left = `${x - holeDiaPx / 2}px`;
						el.style.top = `${y - holeDiaPx / 2}px`;
						signElmt.appendChild(el);
					}
				});
			}
			
			

			const guideArrowsElmt = document.createElement("div");
			guideArrowsElmt.className = `guideArrows ${panel.sign.guideArrow.replace("/", "-").replace(" ", "_").toLowerCase()}`;
			signCont.appendChild(guideArrowsElmt);

			const otherSymbolsElmt = document.createElement("div");
			otherSymbolsElmt.className = `otherSymbols ${panel.sign.otherSymbol.replace("/", "-").replace(" ", "_").toLowerCase()}`;
			guideArrowsElmt.appendChild(otherSymbolsElmt);

			const oSNumElmt = document.createElement("div");
			oSNumElmt.className = `oSNum`;
			otherSymbolsElmt.appendChild(oSNumElmt);

			const actionMessageElmt = document.createElement("div");
			actionMessageElmt.className = `actionMessage`;
			guideArrowsElmt.appendChild(actionMessageElmt);

			const arrowContElmt = document.createElement("div");
			arrowContElmt.className = `arrowContainer`;
			guideArrowsElmt.appendChild(arrowContElmt);

			panelContainerElmt.appendChild(panelElmt);

			// Exit tab
			if (panel.exitTab.number) {
				const txtArr = panel.exitTab.number.toUpperCase().split(/(\d+\S*)/);
				const spanTextElmt = document.createElement("span");
				spanTextElmt.appendChild(document.createTextNode(txtArr[0]))
				exitTabElmt.appendChild(spanTextElmt);
				if (txtArr.length > 1) {
					const spanNumeralElmt = document.createElement("span");
					spanNumeralElmt.className = "numeral";
					spanNumeralElmt.appendChild(document.createTextNode(txtArr[1]));
					exitTabElmt.appendChild(spanNumeralElmt);
					exitTabElmt.appendChild(document.createTextNode(txtArr.slice(2).join("")));
				}
				exitTabElmt.style.visibility = "visible";
				exitTabCont.className += " tabVisible";
				signElmt.className += " tabVisible";
			}

			// Shields
			for (const shield of panel.sign.shields) {
				const toElmt = document.createElement("p");
				toElmt.className = "to";
				toElmt.appendChild(document.createTextNode("TO"));
				shieldsContainerElmt.appendChild(toElmt);

				const bannerShieldContainerElmt = document.createElement("div");
				bannerShieldContainerElmt.className = `bannerShieldContainer ${shield.type} ${shield.bannerType.toLowerCase()} bannerPosition${shield.bannerPosition}`;
				switch (shield.routeNumber.length) {
					case 1:
						bannerShieldContainerElmt.className += " one";
						break;
					case 2:
						bannerShieldContainerElmt.className += " two";
						break;
					case 3:
						bannerShieldContainerElmt.className += " three";
						break;
					default:
						bannerShieldContainerElmt.className += " three";
						break;
				}
				shieldsContainerElmt.appendChild(bannerShieldContainerElmt);

				const bannerElmt = document.createElement("p");
				bannerElmt.className = "banner";
				bannerShieldContainerElmt.appendChild(bannerElmt);

				const shieldElmt = document.createElement("div");
				shieldElmt.className = "shield";
				bannerShieldContainerElmt.appendChild(shieldElmt);

				const shieldImgElmt = document.createElement("object");
				shieldImgElmt.type = "image/svg+xml";
				shieldImgElmt.className = "shieldImg";
				shieldElmt.appendChild(shieldImgElmt);

				const routeNumberElmt = document.createElement("p");
				routeNumberElmt.className = "routeNumber";
				shieldElmt.appendChild(routeNumberElmt);

				if (shield.to) {
					toElmt.style.display = "inline";
					bannerShieldContainerElmt.style.marginLeft = "0";
				}

				// If "Shield Backs" is checked, use directory with images of shields with backs
				//   else, use directory with images of shields with no backs
				let imgDir;
				if (panel.sign.shieldBacks) {
					imgDir = "img/shields-with-backs/";
				} else {
					imgDir = "img/shields-without-backs/";
				}
				
				// Shield type
				var lengthValue = shield.routeNumber.length;
				if (shield.routeNumber.length > 3) {
					lengthValue = 3;
				}
				else if (shield.routeNumber.length == 1) {
					lengthValue = 2;
				}
				var fileExists = 404;
				var ignoreBanner = false;
				while(fileExists != 200) {
					imgFileConstr = shield.type + "-" + lengthValue;
					if (shield.bannerType != "None" && !ignoreBanner) {
						imgFileConstr += "-" + shield.bannerType.toUpperCase();
					}
					fileExists = executeIfFileExist(imgDir + imgFileConstr + ".svg");
					lengthValue -= 1;
					if (lengthValue == 0) {
						if (shield.bannerType != "None" && !ignoreBanner) {		
							ignoreBanner = true;
							lengthValue = shield.routeNumber.length;
							if (shield.routeNumber.length > 3) {
								lengthValue = 3;
							}
							else if (shield.routeNumber.length == 1) {
								lengthValue = 2;
							}
						}
						else {
							fileExists = 200;
						}
					}
				}
				shieldImgElmt.data = imgDir + imgFileConstr + ".svg";
				//shield
				

				// Route Number
				routeNumberElmt.appendChild(document.createTextNode(shield.routeNumber));

				// Route banner
				if (shield.bannerType != "None") {
					bannerElmt.appendChild(document.createTextNode(shield.bannerType));
				}

				// Special states
				
			}

			// Control text
			// Remove and re-add the controlText text
			if (panel.sign.signType === "city_distances") {
				// Render as a two-column list (left label, right miles).
				for (const row of (panel.sign.distanceRows || [])) {
					const rowEl = document.createElement("div");
					rowEl.className = "distanceRow";
					const cityEl = document.createElement("span");
					cityEl.className = "distanceCity";
					cityEl.appendChild(document.createTextNode(row.label));
					const milesEl = document.createElement("span");
					milesEl.className = "distanceMiles";
					milesEl.appendChild(document.createTextNode(row.miles));
					rowEl.appendChild(cityEl);
					rowEl.appendChild(milesEl);
					controlTextElmt.appendChild(rowEl);
				}
			} else {
				const controlTextArray = panel.sign.controlText.split("\n");
				for (let lineNum = 0, length = controlTextArray.length - 1; lineNum < length; lineNum++) {
					controlTextElmt.appendChild(document.createTextNode(controlTextArray[lineNum]));
					controlTextElmt.appendChild(document.createElement("br"));
				}
				controlTextElmt.appendChild(document.createTextNode(controlTextArray[controlTextArray.length - 1]));
			}
			if (panel.sign.oSNum != "" && panel.sign.otherSymbol != "None") {
				signElmt.style.borderBottomLeftRadius = "0";
				signElmt.style.borderBottomRightRadius = "0";
				signElmt.style.borderBottomWidth = "0";
				guideArrowsElmt.style.display = "block";
				guideArrowsElmt.style.visibility = "visible";
				oSNumElmt.style.visibility = "visible";
				oSNumElmt.className = `oSNum`;
				oSNumElmt.appendChild(document.createTextNode(panel.sign.oSNum));
				switch (panel.sign.oSNum.length) {
					case 1:
						oSNumElmt.className += " short";
						break;
					case 2:
						oSNumElmt.className += " short";
						break;
					case 3:
						oSNumElmt.className += " three";
						break;
					case 5:
						oSNumElmt.className += " five";
						break;
					default:
						oSNumElmt.className += " three";
						break;
				}
			}
			
			if (panel.sign.actionMessage != "") {
				actionMessageElmt.style.fontFamily = "Series E";
				signElmt.style.borderBottomLeftRadius = "0";
				signElmt.style.borderBottomRightRadius = "0";
				signElmt.style.borderBottomWidth = "0";
				guideArrowsElmt.style.display = "block";
				guideArrowsElmt.style.visibility = "visible";
				actionMessageElmt.style.visibility = "visible";
				actionMessageElmt.style.display = "inline-flex";
				actionMessageElmt.className = `actionMessage action_message`;
				const txtArr = panel.sign.actionMessage.split(/(\d+\S*)/);
				const txtFrac = txtArr[0].split(/([\u00BC-\u00BE]+\S*)/);
				actionMessageElmt.appendChild(document.createTextNode(txtFrac[0]));
				if (txtArr.length > 1) {
					const spanElmt = document.createElement("span");
					spanElmt.className = "numeral";
					spanElmt.appendChild(document.createTextNode(txtArr[1]));
					actionMessageElmt.appendChild(spanElmt);
					actionMessageElmt.appendChild(document.createTextNode(txtArr.slice(2).join("")));
				}
				if (txtFrac.length > 1) {
					const spanFractionElmt = document.createElement("span");
					spanFractionElmt.className = "fraction";
					spanFractionElmt.appendChild(document.createTextNode(txtFrac[1]));
					actionMessageElmt.appendChild(spanFractionElmt);
					actionMessageElmt.appendChild(document.createTextNode(txtFrac.slice(2).join("")));
				}
			}
			else {
				actionMessageElmt.style.display = "none";
			}
			// Guide arrows
			if ("Side Left" == panel.sign.guideArrow) {
				sideLeftArrowElmt.style.display = "block";
			} else if ("Side Right" == panel.sign.guideArrow) {
				sideRightArrowElmt.style.display = "block";
			} else if ("None" != panel.sign.guideArrow) {
				signElmt.style.borderBottomLeftRadius = "0";
				signElmt.style.borderBottomRightRadius = "0";
				signElmt.style.borderBottomWidth = "0";
				guideArrowsElmt.style.display = "block";
				guideArrowsElmt.style.visibility = "visible";
				if (panel.sign.guideArrowLanes %2 == 0 && panel.sign.guideArrow != "Exit Only" && panel.sign.actionMessage != "") {
					arrowContElmt.appendChild(actionMessageElmt);
					arrowContElmt.className += ` centerText`;
				}
				if ("Exit Only" == panel.sign.guideArrow) {
					const exitOnlyArrowElmt = function() {
						const exitOnlyArrowElmt = document.createElement("span");
						exitOnlyArrowElmt.className = "exitOnlyArrow";
						exitOnlyArrowElmt.appendChild(document.createTextNode(lib.specialCharacters["Down Arrow"]));
						return exitOnlyArrowElmt;
					}
					const downArrowElmt = function() {
						const downArrowElmt = document.createElement("span");
						downArrowElmt.className = "arrow";
						downArrowElmt.style.fontFamily = "Arrows Two";
						downArrowElmt.appendChild(document.createTextNode(lib.specialCharacters["Down Arrow"]));
						return downArrowElmt;
					}

					// Interlase arrows and the words EXIT and ONLY, ensuring
					//   EXIT ONLY is centered between all the arrows.
					for (let arrowIndex = 0, length = panel.sign.guideArrowLanes; arrowIndex < length; arrowIndex++) {
						// Evens
						if (length %2 == 0) {
							if (arrowIndex == Math.floor(length/2)) {
								const textExitOnlySpanElmt = document.createElement("span");
								textExitOnlySpanElmt.appendChild(document.createTextNode("EXIT ONLY"));
								textExitOnlySpanElmt.className = "exitOnlyText";
								arrowContElmt.appendChild(textExitOnlySpanElmt);
								arrowContElmt.appendChild(exitOnlyArrowElmt());
							} else {
								arrowContElmt.appendChild(downArrowElmt());
							}
						} else { // Odds
							if (arrowIndex == Math.floor(length/2)) {
								const textExitSpanElmt = document.createElement("span");
								textExitSpanElmt.appendChild(document.createTextNode("EXIT"));
								textExitSpanElmt.className = "exitOnlyText";
								arrowContElmt.appendChild(textExitSpanElmt);
								arrowContElmt.appendChild(exitOnlyArrowElmt());
								const textOnlySpanElmt = document.createElement("span");
								textOnlySpanElmt.appendChild(document.createTextNode("ONLY"));
								textOnlySpanElmt.className = "exitOnlyText";
								arrowContElmt.appendChild(textOnlySpanElmt);
							} else if (arrowIndex == Math.ceil(length/2)) {
								arrowContElmt.appendChild(exitOnlyArrowElmt());
							} else {
								arrowContElmt.appendChild(downArrowElmt());
							}
						}
					}
				} else {
					if (panel.sign.guideArrow == "Down Arrow" || panel.sign.guideArrow == "Up Arrow") {
						arrowContElmt.style.fontFamily = "Arrows Two";
					} else {
						arrowContElmt.style.fontFamily = "Arrows One";
					}
					for (let arrowIndex = 0, length = panel.sign.guideArrowLanes; arrowIndex < length; arrowIndex++) {
						const arrowElmt = document.createElement("span");
						arrowElmt.className = "arrow";
						let arrowChoice = panel.sign.guideArrow;
						if (panel.sign.guideArrow.includes("/Up")) {
							arrowElmt.className += " rotate180";
						}
						arrowElmt.appendChild(document.createTextNode(lib.specialCharacters[arrowChoice]));
						if (arrowIndex %2 == 0) {
							arrowContElmt.insertBefore(arrowElmt, arrowContElmt.childNodes[0]);
						}
						else {
							arrowContElmt.appendChild(arrowElmt);
						}
					}
				}
			}
			// Bottom Symbols
			switch(panel.sign.otherSymbol) {
				case "Quebec-Style Exit Marker": //Fallthrough
				case "Quebec-Left":
					const markerElmt = document.createElement("object");
					markerElmt.className = "markerImg";
					markerElmt.type = "image/svg+xml";
					markerElmt.data = "img/other-symbols/QC-Exit.svg";
					if (panel.sign.otherSymbol == "Quebec-Left") {
						otherSymbolsElmt.className += " left";
					}
					otherSymbolsElmt.appendChild(markerElmt);
				default:
					
			}
		}

		const focusedPanel = post.panels[currentlySelectedPanelIndex];
		if (focusedPanel) syncSvgPreviewChrome(focusedPanel);

		// Scale preview to match export max size (mm) using CSS px/mm (96dpi assumption).
		// This gives a close-to-1:1 physical preview on most systems and—more importantly—
		// ensures the same mm scale used for export drives the UI layout/clearances.
		requestAnimationFrame(() => {
			renderSvgPreview();
		});
	};

	function svgEscape(s) {
		return String(s ?? "")
			.replace(/&/g, "&amp;")
			.replace(/</g, "&lt;")
			.replace(/>/g, "&gt;")
			.replace(/\"/g, "&quot;")
			.replace(/'/g, "&apos;");
	}

	/** Same topology as export3mf.js `roundedRectContour` — points along outer perimeter (CW). */
	function svgRoundedRectContourPts(w, h, r, segments = 14) {
		const rr = Math.max(0, Math.min(r, Math.min(w, h) / 2));
		const pts = [];
		const cx0 = rr;
		const cx1 = w - rr;
		const cy0 = rr;
		const cy1 = h - rr;
		function arc(cx, cy, a0, a1) {
			for (let i = 0; i <= segments; i++) {
				const t = i / segments;
				const a = a0 + (a1 - a0) * t;
				pts.push({ x: cx + rr * Math.cos(a), y: cy + rr * Math.sin(a) });
			}
		}
		arc(cx1, cy0, -Math.PI / 2, 0);
		arc(cx1, cy1, 0, Math.PI / 2);
		arc(cx0, cy1, Math.PI / 2, Math.PI);
		arc(cx0, cy0, Math.PI, (3 * Math.PI) / 2);
		return pts;
	}

	function svgContourToPathD(pts) {
		if (!pts.length) return "";
		let d = `M ${pts[0].x.toFixed(4)} ${pts[0].y.toFixed(4)}`;
		for (let i = 1; i < pts.length; i++) {
			d += ` L ${pts[i].x.toFixed(4)} ${pts[i].y.toFixed(4)}`;
		}
		return `${d} Z`;
	}

	/** Screen preview: mm → CSS px (CSS defines 1in = 96px; 1in = 25.4mm). Matches printed/CSS “absolute” units, not physical ruler calibration on every display. */
	function mmToCssPx(mm) {
		return (mm * 96) / 25.4;
	}

	/**
	 * City-distances typography metrics in mm (canvas, matches SVG preview font).
	 * Gap between longest city and miles matches typical signage: ~1.5–2× the width of "n".
	 */
	function svgCityDistancesTextMetrics(rows, fontFamily, fontWeight, fontMm, pxPerMm) {
		const canvas = document.createElement("canvas");
		const ctx = canvas.getContext("2d");
		if (!ctx || !rows.length) {
			return { maxLabelMm: 0, maxMilesMm: 0, chNm: Math.max(0.01, fontMm * 0.55) };
		}
		const fontPx = Math.max(8, fontMm * pxPerMm);
		const fam = String(fontFamily || "sans-serif").split(",")[0].trim().replace(/^["']|["']$/g, "") || "sans-serif";
		const fw = Number(fontWeight) >= 600 || fontWeight === "bold" ? "bold" : "normal";
		ctx.font = `${fw} ${fontPx}px ${fam}`;
		let maxLabelMm = 0;
		let maxMilesMm = 0;
		for (const row of rows) {
			maxLabelMm = Math.max(maxLabelMm, ctx.measureText(String(row.label || "")).width / pxPerMm);
			maxMilesMm = Math.max(maxMilesMm, ctx.measureText(String(row.miles || "")).width / pxPerMm);
		}
		const chNm = Math.max(0.01, ctx.measureText("n").width / pxPerMm);
		return { maxLabelMm, maxMilesMm, chNm };
	}

	/**
	 * Compute the complete city-distances layout in mm.
	 * Returns all dimensions needed for both SVG preview and 3MF export, or null if
	 * the panel has no distance rows.
	 *
	 * Exposed on window so export3mf.js can call it without touching the DOM.
	 */
	function computeCityDistancesLayout(panel, maxMm) {
		const CSS_PX_PER_MM    = 96 / 25.4;
		const REF_H_MM         = 10;
		const MUTCD_LINE_PITCH    = 1.75;
		const MUTCD_INSET_X_COEFF = 0.55;
		const MUTCD_INSET_Y_COEFF = 0.5;
		const MUTCD_BORDER_COEFF  = 0.15;
		const MUTCD_GAP_CHARS     = 1.5;
		const CORNER_ROUND_MM     = 10;
		const CORNER_SHARP_MM     = 1;

		const fontFamily = '"Series EM", "Series E", sans-serif';
		const fontWeight = "normal";
		const cornerSharp = (panel.corner || "").toLowerCase() === "sharp";
		// Only render rows that have both a label and miles (skip incomplete in-progress rows).
		const rows = (Array.isArray(panel.sign?.distanceRows) ? panel.sign.distanceRows : [])
			.filter((r) => (r.label || "").trim() && String(r.miles || "").replace(/[^\d]/g, ""));
		if (!rows.length) return null;

		const nR = rows.length;
		const H_typoNorm = 1 + Math.max(0, nR - 1) * MUTCD_LINE_PITCH;

		const m0     = svgCityDistancesTextMetrics(rows, fontFamily, fontWeight, REF_H_MM, CSS_PX_PER_MM);
		const gap0   = MUTCD_GAP_CHARS * m0.chNm;
		const textW0 = m0.maxLabelMm + gap0 + m0.maxMilesMm;
		const textH0 = REF_H_MM * H_typoNorm;

		const insetX0   = MUTCD_INSET_X_COEFF * REF_H_MM;
		const insetY0   = MUTCD_INSET_Y_COEFF * REF_H_MM;
		const borderRef = MUTCD_BORDER_COEFF  * REF_H_MM;
		const faceW0    = textW0 + 2 * insetX0 + 2 * borderRef;
		const faceH0    = textH0 + 2 * insetY0 + 2 * borderRef;

		const clampedMax = Math.max(10, maxMm || 175);
		const faceScale  = clampedMax / Math.max(faceW0, faceH0);
		const wMm        = faceW0 * faceScale;
		const hMm        = faceH0 * faceScale;
		const drawFontMm = REF_H_MM  * faceScale;
		const borderMm   = borderRef * faceScale;
		const insetXMm   = insetX0   * faceScale;
		const insetYMm   = insetY0   * faceScale;

		let radiusMm = cornerSharp ? CORNER_SHARP_MM : CORNER_ROUND_MM;
		radiusMm = Math.min(radiusMm, wMm / 2 - 0.01, hMm / 2 - 0.01);

		const contentX = borderMm;
		const contentY = borderMm;
		const contentW = wMm - 2 * borderMm;
		const contentH = hMm - 2 * borderMm;
		const typoX    = contentX + insetXMm;
		const typoY    = contentY + insetYMm;
		const typoW    = Math.max(0.1, contentW - 2 * insetXMm);
		const typoH    = Math.max(0.1, contentH - 2 * insetYMm);

		const cityX       = typoX;
		const milesRightX = typoX + typoW;

		const lineH  = drawFontMm * MUTCD_LINE_PITCH;
		const blockH = drawFontMm * H_typoNorm;
		const firstY = typoY + (typoH - blockH) / 2 + drawFontMm * 0.88;

		const rowBaselines = rows.map((row, i) => ({
			label: String(row.label || ""),
			miles: String(row.miles || ""),
			y: firstY + i * lineH,
		}));

		return {
			wMm, hMm, radiusMm, borderMm, drawFontMm,
			fontFamily, fontWeight,
			cityX, milesRightX,
			rowBaselines,
			color: panel.color || "green",
		};
	}

	// Expose so export3mf.js can call it without reading the DOM.
	window.computeCityDistancesLayout = computeCityDistancesLayout;

	function renderSvgPreview() {
		const svgWrap = document.getElementById("svgPanelContainer");
		if (!svgWrap) return;
		const panel = post.panels[currentlySelectedPanelIndex];
		if (!panel) return;

		// Guard: if Series EM hasn't loaded yet, the canvas fallback font would give wrong
		// measurements and produce incorrect sign proportions.  Schedule a re-render once
		// all fonts are ready (this only fires on the first paint — subsequent calls happen
		// after user interaction by which point the font is already loaded).
		if (!document.fonts.check("normal 10px 'Series EM'")) {
			document.fonts.ready.then(() => renderSvgPreview());
			// Still render now with whatever font is available so the sign isn't blank.
		}

		// ── Physical constants (no HTML DOM reads) ────────────────────────────────
		// Standard CSS px/mm ratio used only for canvas text measurement.
		const CSS_PX_PER_MM = 96 / 25.4;

		// Corner radius (physical mm). Border is content-driven — set below.
		const CORNER_ROUND_MM = 10;
		const CORNER_SHARP_MM = 1;

		const cornerSharp = (panel.corner || "").toLowerCase() === "sharp";
		let   radiusMm = cornerSharp ? CORNER_SHARP_MM : CORNER_ROUND_MM;
		// borderMm is derived from letter height after layout — declared here, set in layout block.
		let   borderMm = 4; // safe fallback; overridden for city_distances below

		// Colors from the panel model.
		const bg = (lib.colors && panel.color && lib.colors[panel.color]) ? lib.colors[panel.color] : "#234F1E";
		const fg = "#FFFFFF";

		// Font — Series EM is the MUTCD Extended typeface used by the HTML preview.
		// The @font-face declaration only registers font-weight: normal (no bold variant).
		// Using "700" triggers faux-bold synthesis (slightly wider/different metrics than
		// the printed sign, which inherited normal weight from CSS).  Use normal to match.
		const fontFamily = "\"Series EM\", \"Series E\", sans-serif";
		const fontWeight = "normal";

		// ── Screw / countersink geometry (matches export3mf.js buildBaseMesh) ────
		const clampSvg = (n, a, b) => Math.max(a, Math.min(b, n));
		const holeDiaMm      = 4.2;
		const holeR          = holeDiaMm / 2;
		const csDiaMm        = clampSvg(holeDiaMm * 2.2, holeDiaMm + 2.0, holeDiaMm + 10.0);
		const csR            = csDiaMm / 2;
		const halfAngleRad   = (82 / 2) * (Math.PI / 180);
		const baseThicknessMm = 3.0;
		let   csDepthMm      = (csR - holeR) / Math.tan(halfAngleRad);
		csDepthMm = clampSvg(csDepthMm, 0.4, baseThicknessMm - 0.3);
		const screwHeadDiaMm = 8.0;
		const screwHeadR     = screwHeadDiaMm / 2;
		const COUNTERSINK_INSET_BEYOND_WHITE_MM = 5.0;

		// ── Sign type + data ──────────────────────────────────────────────────────
		const signType = panel.sign?.signType || "city_distances";
		const rows = signType === "city_distances" && Array.isArray(panel.sign.distanceRows)
			? panel.sign.distanceRows
			: [];

		// ── MUTCD §2E.13 proportions (all in units of letter height H) ──────────────
		// Interline clear band ≈ ¾H  →  baseline pitch = 1.75H.
		// Lateral inset (left/right) from inner green edge ≈ 1H.
		// Vertical inset (top/bottom) ≈ 0.75H — text sits slightly closer to top/bottom
		//   than sides, matching the printed sign and SHS D2-series plates.
		// White border width ≈ ¼H (Standard Highway Signs D2-series).
		// Horizontal gap between end of city name and start of miles ≈ 1.5 char widths.
		let wMm, hMm, textSvg = "";

		if (signType === "city_distances" && rows.length) {
			// Delegate entirely to the shared layout function so SVG preview and 3MF
			// export always use identical geometry.
			const L = computeCityDistancesLayout(panel, exportMaxMm);
			if (L) {
				wMm      = L.wMm;
				hMm      = L.hMm;
				borderMm = L.borderMm;
				radiusMm = L.radiusMm;
				for (const r of L.rowBaselines) {
					textSvg += `<text x="${L.cityX.toFixed(3)}" y="${r.y.toFixed(3)}" fill="${svgEscape(fg)}" font-family="${svgEscape(fontFamily)}" font-size="${L.drawFontMm.toFixed(3)}" font-weight="${svgEscape(fontWeight)}">${svgEscape(r.label)}</text>`;
					textSvg += `<text x="${L.milesRightX.toFixed(3)}" y="${r.y.toFixed(3)}" fill="${svgEscape(fg)}" font-family="${svgEscape(fontFamily)}" font-size="${L.drawFontMm.toFixed(3)}" font-weight="${svgEscape(fontWeight)}" text-anchor="end">${svgEscape(r.miles)}</text>`;
				}
			}
		} else {
			// Guide sign or empty — square-ish default
			wMm = exportMaxMm;
			hMm = exportMaxMm;
			const refH  = REF_H_MM;
			const lines = String(panel.sign?.controlText || "").split("\n").filter(Boolean);
			const lineH = refH * 1.25 * (exportMaxMm / (lines.length * refH * 1.25 + 4 * refH));
			let y = hMm / 2 - ((lines.length - 1) * lineH) / 2 + lineH * 0.38;
			for (const line of lines) {
				textSvg += `<text x="${(wMm / 2).toFixed(3)}" y="${y.toFixed(3)}" fill="${svgEscape(fg)}" font-family="${svgEscape(fontFamily)}" font-size="${lineH.toFixed(3)}" font-weight="${svgEscape(fontWeight)}" text-anchor="middle">${svgEscape(line)}</text>`;
				y += lineH;
			}
		}

		// ── Screw holes ───────────────────────────────────────────────────────────
		const insetTargetMm = Math.max(
			borderMm + COUNTERSINK_INSET_BEYOND_WHITE_MM + csR,
			radiusMm + csR + 0.25
		);
		const isWide = wMm >= hMm;
		const cx = wMm / 2;
		const cy = hMm / 2;
		let holes = [];
		if (panel.screwHolesEnabled) {
			const inset = insetTargetMm;
			if (isWide) {
				holes = [[inset, cy], [wMm - inset, cy]];
			} else {
				holes = [[cx, inset], [cx, hMm - inset]];
			}
		}

		function svgHoleStack(hx, hy) {
			const sw = Math.max(0.08, Math.min(0.25, csR * 0.03));
			return `
  <g transform="translate(${hx.toFixed(3)},${hy.toFixed(3)})">
    <title>Ø${holeDiaMm} mm hole · Ø${csDiaMm.toFixed(2)} mm countersink (${csDepthMm.toFixed(2)} mm deep, 82°) · ~Ø${screwHeadDiaMm} mm screw head</title>
    <circle r="${csR.toFixed(3)}" fill="rgba(55,55,55,0.85)"/>
    <circle r="${screwHeadR.toFixed(3)}" fill="rgba(190,190,195,0.45)" stroke="#777" stroke-width="${sw.toFixed(3)}"/>
    <circle r="${holeR.toFixed(3)}" fill="#070707"/>
  </g>`;
		}

		// ── SVG output ────────────────────────────────────────────────────────────
		const basePlateMarginMm = Math.max(0.8, borderMm * 0.45 + 0.35);
		const vbW = wMm + 2 * basePlateMarginMm;
		const vbH = hMm + 2 * basePlateMarginMm;
		const outerRx = radiusMm + basePlateMarginMm;
		const bw = borderMm;
		const iw = Math.max(0.1, wMm - 2 * bw);
		const ih = Math.max(0.1, hMm - 2 * bw);
		const ir = Math.max(0, radiusMm - bw);
		const outerFaceD = svgContourToPathD(svgRoundedRectContourPts(wMm, hMm, radiusMm));
		const innerPts   = svgRoundedRectContourPts(iw, ih, ir).map((p) => ({ x: p.x + bw, y: p.y + bw }));
		const innerFaceD = svgContourToPathD(innerPts.slice().reverse());
		const borderRingD = `${outerFaceD} ${innerFaceD}`;

		const dispWpx = mmToCssPx(vbW);
		const dispHpx = mmToCssPx(vbH);

		svgWrap.innerHTML = `
<svg xmlns="http://www.w3.org/2000/svg" width="${dispWpx.toFixed(3)}px" height="${dispHpx.toFixed(3)}px" viewBox="${(-basePlateMarginMm).toFixed(3)} ${(-basePlateMarginMm).toFixed(3)} ${vbW.toFixed(3)} ${vbH.toFixed(3)}">
  <rect x="${(-basePlateMarginMm).toFixed(3)}" y="${(-basePlateMarginMm).toFixed(3)}" width="${vbW.toFixed(3)}" height="${vbH.toFixed(3)}" rx="${outerRx.toFixed(3)}" ry="${outerRx.toFixed(3)}"
        fill="${svgEscape(bg)}" stroke="none"/>
  <path fill="${svgEscape(fg)}" fill-rule="evenodd" stroke="none" d="${borderRingD}"/>
  ${textSvg}
  ${holes.map(([x, y]) => svgHoleStack(x, y)).join("")}
</svg>`;
	}

	return {
		init : init,
		newPanel : newPanel,
		duplicatePanel : duplicatePanel,
		deletePanel : deletePanel,
		shiftLeft : shiftLeft,
		shiftRight : shiftRight,
		changeEditingPanel : changeEditingPanel,
		newShield : newShield,
		addDistanceRow : addDistanceRow,
		sortDistanceRowsByMiles : sortDistanceRowsByMiles,
		loadGuideShowcase : loadGuideShowcase,
		readForm : readForm,
		export3d : async function() {
			try {
				const panel = post.panels[currentlySelectedPanelIndex];
				const layout = (panel?.sign?.signType === "city_distances")
					? computeCityDistancesLayout(panel, exportMaxMm)
					: null;
				await export3mf.exportCurrentSignTo3mf({ layout });
			} catch (e) {
				alert(`3D export failed: ${e && e.message ? e.message : e}`);
				// eslint-disable-next-line no-console
				console.error(e);
			}
		},
		selfTest3d : async function() {
			try {
				await export3mf.runSelfTestUI();
			} catch (e) {
				alert(`3D self-test failed: ${e && e.message ? e.message : e}`);
				// eslint-disable-next-line no-console
				console.error(e);
			}
		}
	};
})();
