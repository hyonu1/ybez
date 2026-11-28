(() => {
    "use strict";

    const svgNS = "http://www.w3.org/2000/svg";
    const leafColors = ["#E8B83A", "#E58A3A", "#D2452E", "#B5392A"];
    const random = (min, max) => min + Math.random() * (max - min);

    function svgElement(name, attributes) {
        const element = document.createElementNS(svgNS, name);
        for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
        return element;
    }

    function snowflake() {
        const svg = svgElement("svg", { viewBox: "0 0 24 24", fill: "none", "stroke-linecap": "round", "stroke-linejoin": "round" });
        const arm = "M12 12V2 M12 5.8L9.6 3.7 M12 5.8L14.4 3.7 M12 8.9L8.6 6.3 M12 8.9L15.4 6.3";
        for (const [stroke, width] of [["#9FC2E4", 2.5], ["#FFFFFF", 1.4]]) {
            const group = svgElement("g", { stroke, "stroke-width": width });
            for (let angle = 0; angle < 360; angle += 60)
                group.append(svgElement("path", { d: arm, transform: "rotate(" + angle + " 12 12)" }));
            svg.append(group);
        }
        return svg;
    }

    function mapleLeaf(color) {
        const svg = svgElement("svg", { viewBox: "0 0 24 24" });
        svg.append(svgElement("path", {
            fill: color,
            d: "M12 1l2.2 5.7 2.4-1.6-1 6 3.7-3.1.3 2.6 3.3-.7-1.6 3.7 1.2.8-6.3 4.1.5 1.8-4.3-.7.3 3.8h-1.3l.3-3.8-4.3.7.5-1.8-6.3-4.1 1.2-.8-1.6-3.7 3.3.7.3-2.6 3.7 3.1-1-6 2.4 1.6Z"
        }));
        return svg;
    }

    function mount() {
        if (document.documentElement.classList.contains("ybez-fixed1920-shell")) return;
        const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
        const override = new URLSearchParams(location.search).get("snow");
        let layer;
        function season() {
            if (motion.matches || override === "0") return "";
            const month = new Date().getMonth() + 1;
            if (override === "1" || month === 12 || month <= 2) return "snow";
            return month >= 9 && month <= 11 ? "autumn" : "";
        }
        function sync() {
            const current = season();
            if (layer && layer.dataset.season !== current) {
                layer.remove();
                layer = null;
            }
            if (!current || layer || document.hidden) return;
            const snow = current === "snow";
            layer = document.createElement("div");
            layer.className = "ybez-winter-snow";
            layer.dataset.season = current;
            layer.setAttribute("aria-hidden", "true");
            const particleCount = snow ? 22 : 5;
            for (let i = 0; i < particleCount; i++) {
                const particle = document.createElement("span");
                const speed = snow ? random(18, 29) : random(45, 72);
                const duration = (window.innerHeight + 40) / speed;
                particle.style.left = (snow ? random(0, 100) : random(-16, 100)) + "%";
                particle.style.setProperty("--size", (snow ? random(6, 16) : random(7, 17)) + "px");
                particle.style.setProperty("--fall", duration + "s");
                particle.style.setProperty("--delay", -random(0, duration) + "s");
                particle.style.setProperty("--drift", snow ? "0px" : random(0.12, 0.24) * window.innerWidth + "px");
                particle.style.setProperty("--sway", random(2, 6) + "px");
                particle.style.setProperty("--cycle", (snow ? random(3, 5) : random(1.3, 2.4)) + "s");
                particle.append(snow ? snowflake() : mapleLeaf(leafColors[i % leafColors.length]));
                layer.append(particle);
            }
            document.body.prepend(layer);
        }
        motion.addEventListener("change", sync);
        document.addEventListener("visibilitychange", sync);
        // Re-evaluate the calendar on long-running pages and resume from background tabs.
        window.setInterval(sync, 60000);
        sync();
    }

    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount, { once: true });
    else mount();
})();
