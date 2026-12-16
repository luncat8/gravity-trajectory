/* textured-skin.js — starfield backdrop + solid/glass panel switch demo */
(function () {
	"use strict";

	const $ = id => document.getElementById(id);
	const bg = $("bg");
	const ctx = bg.getContext("2d");
	const STAR_COUNT = 120;
	const stars = [];

	function initStars() {
		const w = bg.width = window.innerWidth;
		const h = bg.height = window.innerHeight;
		stars.length = 0;
		for (let i = 0; i < STAR_COUNT; i++) {
			stars.push({
				x: Math.random() * w,
				y: Math.random() * h,
				r: Math.random() * 1.2 + 0.3,
				tw: Math.random() * Math.PI * 2
			});
		}
	}

	function drawStars(t) {
		ctx.clearRect(0, 0, bg.width, bg.height);
		for (let i = 0; i < stars.length; i++) {
			const s = stars[i];
			const a = 0.35 + 0.45 * (0.5 + 0.5 * Math.sin(t * 0.0014 + s.tw));
			ctx.fillStyle = "rgba(200, 224, 255," + a.toFixed(3) + ")";
			ctx.beginPath();
			ctx.arc(s.x, s.y, s.r, 0, 6.2832);
			ctx.fill();
		}
		requestAnimationFrame(drawStars);
	}

	initStars();
	window.addEventListener("resize", initStars);
	requestAnimationFrame(drawStars);

	/* switch the interchangeable panels between the two skin families */
	const switchBtn = $("switchBtn");
	const panels = document.querySelectorAll("[data-skin]");
	let skin = "mixed";

	function applySkin(next) {
		skin = next;
		for (let i = 0; i < panels.length; i++) {
			const p = panels[i];
			p.className = p.className.replace(/\bpanel-(solid|glass)\b/, "panel-" + next);
		}
		switchBtn.textContent = "switch: " + (next === "glass" ? "solid" : "glass");
	}

	switchBtn.addEventListener("click", () => applySkin(skin === "glass" ? "solid" : "glass"));

	/* launch button: brief burn flash on the bridge view */
	const bridge = document.querySelector(".bridge");
	$("launchBtn").addEventListener("click", () => {
		if (bridge.classList.contains("burn")) return;
		bridge.classList.add("burn");
		setTimeout(() => bridge.classList.remove("burn"), 900);
	});
})();
