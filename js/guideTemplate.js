/**
 * Guide sign template library.
 *
 * City distances already follows a focused pattern (distanceRows + renderDistanceRowsEditor).
 * Guide rendering still lives largely in main.js redraw(); this module is the home for
 * migrating guide features one-by-one:
 *
 *   1. controlDestinations — control text / destinations block
 *   2. routeShields — shields container + editor hooks
 *   3. exitTab — panel.exitTab + tab chrome
 *   4. laneArrows — guideArrows strip
 *   5. bottomSymbol — Quebec / other markers
 *   6. actionStrip — action message row
 *
 * Each step should add a small renderer or data helper here, then thin the matching branch in redraw().
 */
const GuideTemplate = (function () {
	const FEATURE_ORDER = Object.freeze([
		"controlDestinations",
		"routeShields",
		"exitTab",
		"laneArrows",
		"bottomSymbol",
		"actionStrip",
	]);

	/** Constructor options for `new Sign(...)` — blank guide scaffold (no sample cities). */
	function blankGuideSignOpts() {
		return {
			controlText: "",
			signType: "guide",
			distanceRows: [],
			shieldPosition: "Above",
			shieldBacks: false,
			guideArrow: "None",
			guideArrowLanes: 1,
			otherSymbol: "None",
			oSNum: "",
			actionMessage: "",
			shields: [],
		};
	}

	/** Default new panel: city distances with the same seed rows as `applySignTypeExampleSettings`. */
	function defaultCityDistancesSignOpts() {
		const distanceRows = [
			{ label: "Kansas City", miles: "1255" },
			{ label: "Hillsboro", miles: "1420" },
			{ label: "Las Vegas", miles: "2325" },
			{ label: "Reno", miles: "2766" }
		];
		return {
			signType: "city_distances",
			distanceRows,
			controlText: distanceRows.map((r) => `${r.label} ${r.miles}`).join("\n"),
			shieldPosition: "Above",
			shieldBacks: false,
			guideArrow: "None",
			guideArrowLanes: 1,
			otherSymbol: "None",
			oSNum: "",
			actionMessage: "",
			shields: [],
		};
	}

	/** Arguments for `new ExitTab(number, position, width)` matching blank guide layout. */
	function blankExitTabConstructorArgs() {
		return ["", "Right", "Narrow"];
	}

	/**
	 * Reset panel.sign + exit tab to the blank guide template (used when switching template to Guide).
	 * Does not change panel color, corners, or screw holes.
	 */
	function applyBlankGuide(panel) {
		if (!panel || !panel.sign || !panel.exitTab) return;
		const signOpts = blankGuideSignOpts();
		Object.assign(panel.sign, signOpts);
		const [num, pos, wid] = blankExitTabConstructorArgs();
		panel.exitTab.number = num;
		panel.exitTab.position = pos;
		panel.exitTab.width = wid;
	}

	return {
		FEATURE_ORDER,
		blankGuideSignOpts,
		defaultCityDistancesSignOpts,
		blankExitTabConstructorArgs,
		applyBlankGuide,
	};
})();
