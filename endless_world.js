/*
 * Endless-world deterministic chunk and mass hierarchy.
 * Absolute root/chunk addresses are the identity; generated data never depends
 * on residency or the order in which callers ask for it.
 */
(function (scope) {
	'use strict';

	const CHUNK_SIZE = 1024;
	const CHUNKS_PER_ROOT = 16;
	const ROOT_SIZE = CHUNK_SIZE * CHUNKS_PER_ROOT;
	const MAX_LEVEL = 4;
	const MIN_ROOT_MASS = 96;
	const ROOT_MASS_SPAN = 64;
	const REFERENCE_DENSITY = (MIN_ROOT_MASS + ROOT_MASS_SPAN / 2) / (ROOT_SIZE * ROOT_SIZE);
	const MASS_TO_STRENGTH = 1 / (MIN_ROOT_MASS + ROOT_MASS_SPAN / 2);
	const GRAVITY_MU = 400000;
	const GRAVITY_SOFTENING = 60;
	const DEFAULT_TAIL_TOLERANCE = 0.001;

	const SALT_ROOT_MASS = 0x1729a1;
	const SALT_SPLIT = 0x2a8f31;
	const SALT_COUNT = 0x3bc5d7;
	const SALT_POSITION = 0x4d10e9;
	const SALT_PLANET_MASS = 0x5e72fb;

	function mix32(value) {
		value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
		value = Math.imul(value ^ (value >>> 15), 0x846ca68b);
		return (value ^ (value >>> 16)) >>> 0;
	}

	function foldInteger(value) {
		if (!Number.isSafeInteger(value)) throw new RangeError('EndlessWorld: coordinates must be safe integers');
		const low = value | 0;
		const high = Math.floor(value / 4294967296) | 0;
		return mix32(low ^ Math.imul(high, 0x9e3779b1));
	}

	function hashPrefix(seed, foldX, foldY, level, x, y, salt) {
		let value = mix32(seed >>> 0 ^ salt);
		value = mix32(value ^ foldX);
		value = mix32(value ^ Math.imul(foldY, 0x85ebca6b));
		value = mix32(value ^ Math.imul(level + 1, 0xc2b2ae35));
		value = mix32(value ^ Math.imul(foldInteger(x), 0x27d4eb2f));
		return mix32(value ^ Math.imul(foldInteger(y), 0x165667b1));
	}

	function unitFromPrefix(prefix, index) {
		return mix32(prefix ^ Math.imul(index + 1, 0x9e3779b1)) / 4294967296;
	}

	function hashFolded(seed, foldX, foldY, level, x, y, salt, index) {
		return mix32(hashPrefix(seed, foldX, foldY, level, x, y, salt) ^
			Math.imul(index + 1, 0x9e3779b1));
	}

	function hash(seed, rootX, rootY, level, x, y, salt, index) {
		return hashFolded(seed, foldInteger(rootX), foldInteger(rootY),
			level, x, y, salt, index);
	}

	function unitFolded(seed, foldX, foldY, level, x, y, salt, index) {
		return hashFolded(seed, foldX, foldY, level, x, y, salt, index) / 4294967296;
	}

	function unit(seed, rootX, rootY, level, x, y, salt, index) {
		return hash(seed, rootX, rootY, level, x, y, salt, index) / 4294967296;
	}

	function checkRoot(rootX, rootY) {
		if (!Number.isSafeInteger(rootX) || !Number.isSafeInteger(rootY)) {
			throw new RangeError('EndlessWorld: root coordinates must be safe integers');
		}
	}

	function nominalRootMass(seed, rootX, rootY) {
		checkRoot(rootX, rootY);
		return nominalRootMassFolded(seed, foldInteger(rootX), foldInteger(rootY));
	}

	function nominalRootMassFolded(seed, foldX, foldY) {
		return MIN_ROOT_MASS + ROOT_MASS_SPAN *
			unitFolded(seed, foldX, foldY, 0, 0, 0, SALT_ROOT_MASS, 0);
	}

	function splitMasses(seed, rootX, rootY, level, x, y, total, count) {
		return splitMassesFolded(seed, foldInteger(rootX), foldInteger(rootY),
			level, x, y, total, count);
	}

	function splitMassesFolded(seed, foldX, foldY, level, x, y, total, count) {
		const weights = new Float64Array(count);
		const prefix = hashPrefix(seed, foldX, foldY, level, x, y, SALT_SPLIT);
		let weightTotal = 0;
		for (let i = 0; i < count; i++) {
			weights[i] = 0.5 + unitFromPrefix(prefix, i);
			weightTotal += weights[i];
		}
		const masses = new Float64Array(count);
		let assigned = 0;
		for (let i = 0; i < count - 1; i++) {
			masses[i] = total * weights[i] / weightTotal;
			assigned += masses[i];
		}
		masses[count - 1] = total - assigned;
		return masses;
	}

	function childAddress(node, index) {
		return {
			x: node.x * 2 + (index & 1),
			y: node.y * 2 + (index >> 1)
		};
	}

	function nodeBounds(level, x, y) {
		const span = CHUNKS_PER_ROOT / (1 << level);
		return {
			x: x * span * CHUNK_SIZE,
			y: y * span * CHUNK_SIZE,
			width: span * CHUNK_SIZE,
			height: span * CHUNK_SIZE
		};
	}

	function leafPlanets(seed, rootX, rootY, x, y, budget, capture) {
		return leafPlanetsFolded(seed, foldInteger(rootX), foldInteger(rootY),
			rootX, rootY, x, y, budget, capture);
	}

	function leafPlanetsFolded(seed, foldX, foldY, rootX, rootY, x, y, budget, capture) {
		const count = 1 + hashFolded(seed, foldX, foldY, MAX_LEVEL, x, y, SALT_COUNT, 0) % 4;
		const masses = splitMassesFolded(seed, foldX, foldY, MAX_LEVEL, x, y, budget, count);
		const planets = capture ? [] : null;
		let mass = 0;
		let momentX = 0;
		let momentY = 0;
		const positionPrefix = hashPrefix(seed, foldX, foldY, MAX_LEVEL, x, y, SALT_POSITION);
		for (let i = 0; i < count; i++) {
			const localX = CHUNK_SIZE * unitFromPrefix(positionPrefix, i * 2);
			const localY = CHUNK_SIZE * unitFromPrefix(positionPrefix, i * 2 + 1);
			const planetMass = masses[i];
			if (planets) planets.push({
				id: String(seed >>> 0) + ':' + rootX + ',' + rootY + ':' + x + ',' + y + ':' + i,
				rootX: rootX,
				rootY: rootY,
				chunkX: x,
				chunkY: y,
				item: i,
				mass: planetMass,
				localX: localX,
				localY: localY
			});
			mass += planetMass;
			momentX += planetMass * (x * CHUNK_SIZE + localX);
			momentY += planetMass * (y * CHUNK_SIZE + localY);
		}
		return {
			planets: planets,
			mass: mass,
			centerX: momentX / mass,
			centerY: momentY / mass
		};
	}

	function buildNode(seed, rootX, rootY, level, x, y, budget, targetChunk) {
		const result = {
			id: String(seed >>> 0) + ':' + rootX + ',' + rootY + ':' + level + ':' + x + ',' + y,
			seed: seed >>> 0,
			rootX: rootX,
			rootY: rootY,
			level: level,
			x: x,
			y: y,
			bounds: nodeBounds(level, x, y),
			mass: 0,
			centerX: 0,
			centerY: 0,
			children: null,
			targetNode: null,
			planets: null
		};
		if (level === MAX_LEVEL) {
			const capture = !targetChunk ||
				(targetChunk.x === x && targetChunk.y === y);
			const leaf = leafPlanets(seed, rootX, rootY, x, y, budget, capture);
			result.planets = leaf.planets;
			result.mass = leaf.mass;
			result.centerX = leaf.centerX;
			result.centerY = leaf.centerY;
			if (capture) result.targetNode = result;
			return result;
		}

		const masses = splitMasses(seed, rootX, rootY, level, x, y, budget, 4);
		result.children = targetChunk ? null : [];
		let momentX = 0;
		let momentY = 0;
		for (let i = 0; i < 4; i++) {
			const address = childAddress(result, i);
			const childContainsTarget = !targetChunk ||
				(targetChunk.x >= address.x * (1 << (MAX_LEVEL - level - 1)) &&
				 targetChunk.x < (address.x + 1) * (1 << (MAX_LEVEL - level - 1)) &&
				 targetChunk.y >= address.y * (1 << (MAX_LEVEL - level - 1)) &&
				 targetChunk.y < (address.y + 1) * (1 << (MAX_LEVEL - level - 1)));
			const child = buildNode(seed, rootX, rootY, level + 1,
				address.x, address.y, masses[i], targetChunk);
			if (result.children) result.children.push(child);
			if (childContainsTarget) result.targetNode = child.targetNode;
			result.mass += child.mass;
			momentX += child.mass * child.centerX;
			momentY += child.mass * child.centerY;
		}
		result.centerX = momentX / result.mass;
		result.centerY = momentY / result.mass;
		return result;
	}

	const ROOT_CACHE_MAX = 512;
	const rootCache = new Map();
	function rootCacheKey(seed, rootX, rootY) {
		return (seed >>> 0) + ':' + rootX + ',' + rootY;
	}
	function clearRootCache() {
		rootCache.clear();
		fieldRootCache.clear();
		centroidCache.clear();
	}

	const NODE_OFFSETS = [0, 1, 5, 21, 85];
	const ROOT_NODE_COUNT = 341;
	const ROOT_CHUNK_COUNT = CHUNKS_PER_ROOT * CHUNKS_PER_ROOT;
	const ROOT_PLANET_SLOTS = ROOT_CHUNK_COUNT * 4;
	/* Only near roots need the whole hierarchy. A long shell (e.g. 3969
	 * sources at seed 8) otherwise evicts the entire previous query on
	 * every refresh. Keep the exact level-zero source separately. */
	const FIELD_ROOT_CACHE_MAX = 1200;
	const CENTROID_CACHE_MAX = 16384;
	const fieldRootCache = new Map();
	const centroidCache = new Map();

	const centroidBudgets = new Float64Array(ROOT_NODE_COUNT);
	const centroidMasses = new Float64Array(ROOT_NODE_COUNT);
	const centroidX = new Float64Array(ROOT_NODE_COUNT);
	const centroidY = new Float64Array(ROOT_NODE_COUNT);
	const splitScratch = new Float64Array(4);

	function splitMassesFoldedInto(seed, foldX, foldY, level, x, y, total, count, out) {
		const prefix = hashPrefix(seed, foldX, foldY, level, x, y, SALT_SPLIT);
		let weightTotal = 0;
		for (let i = 0; i < count; i++) {
			const weight = 0.5 + unitFromPrefix(prefix, i);
			out[i] = weight;
			weightTotal += weight;
		}
		let assigned = 0;
		for (let i = 0; i < count - 1; i++) {
			out[i] = total * out[i] / weightTotal;
			assigned += out[i];
		}
		out[count - 1] = total - assigned;
		return out;
	}

	function buildRootCentroid(seed, rootX, rootY) {
		const foldX = foldInteger(rootX);
		const foldY = foldInteger(rootY);
		centroidBudgets[0] = nominalRootMassFolded(seed, foldX, foldY);
		for (let level = 0; level < MAX_LEVEL; level++) {
			const width = 1 << level;
			const childWidth = width << 1;
			for (let y = 0; y < width; y++) {
				for (let x = 0; x < width; x++) {
					const parent = NODE_OFFSETS[level] + y * width + x;
					const childMasses = splitMassesFoldedInto(seed, foldX, foldY, level,
						x, y, centroidBudgets[parent], 4, splitScratch);
					for (let i = 0; i < 4; i++) {
						const childX = x * 2 + (i & 1);
						const childY = y * 2 + (i >> 1);
						centroidBudgets[NODE_OFFSETS[level + 1] + childY * childWidth + childX] = childMasses[i];
					}
				}
			}
		}
		const leafOffset = NODE_OFFSETS[MAX_LEVEL];
		for (let y = 0; y < CHUNKS_PER_ROOT; y++) {
			for (let x = 0; x < CHUNKS_PER_ROOT; x++) {
				const leaf = y * CHUNKS_PER_ROOT + x;
				const nodeIndex = leafOffset + leaf;
				const count = 1 + hashFolded(seed, foldX, foldY, MAX_LEVEL,
					x, y, SALT_COUNT, 0) % 4;
				const masses = splitMassesFoldedInto(seed, foldX, foldY, MAX_LEVEL,
					x, y, centroidBudgets[nodeIndex], count, splitScratch);
				const positionPrefix = hashPrefix(seed, foldX, foldY, MAX_LEVEL,
					x, y, SALT_POSITION);
				let mass = 0;
				let momentX = 0;
				let momentY = 0;
				for (let i = 0; i < count; i++) {
					const localX = CHUNK_SIZE * unitFromPrefix(positionPrefix, i * 2);
					const localY = CHUNK_SIZE * unitFromPrefix(positionPrefix, i * 2 + 1);
					const planetMass = masses[i];
					mass += planetMass;
					momentX += planetMass * (x * CHUNK_SIZE + localX);
					momentY += planetMass * (y * CHUNK_SIZE + localY);
				}
				centroidMasses[nodeIndex] = mass;
				centroidX[nodeIndex] = momentX / mass;
				centroidY[nodeIndex] = momentY / mass;
			}
		}
		for (let level = MAX_LEVEL - 1; level >= 0; level--) {
			const width = 1 << level;
			const childWidth = width << 1;
			for (let y = 0; y < width; y++) {
				for (let x = 0; x < width; x++) {
					const parent = NODE_OFFSETS[level] + y * width + x;
					let mass = 0;
					let momentX = 0;
					let momentY = 0;
					for (let i = 0; i < 4; i++) {
						const childX = x * 2 + (i & 1);
						const childY = y * 2 + (i >> 1);
						const child = NODE_OFFSETS[level + 1] + childY * childWidth + childX;
						mass += centroidMasses[child];
						momentX += centroidMasses[child] * centroidX[child];
						momentY += centroidMasses[child] * centroidY[child];
					}
					centroidMasses[parent] = mass;
					centroidX[parent] = momentX / mass;
					centroidY[parent] = momentY / mass;
				}
			}
		}
		return { mass: centroidMasses[0], x: centroidX[0], y: centroidY[0] };
	}

	function rootCentroid(seed, x, y) {
		const key = rootCacheKey(seed, x, y);
		let point = centroidCache.get(key);
		if (point) return point;
		const detailed = fieldRootCache.get(key);
		if (detailed) {
			fieldRootCache.delete(key);
			fieldRootCache.set(key, detailed);
			point = { mass: detailed.masses[0], x: detailed.centerX[0], y: detailed.centerY[0] };
		} else {
			if (EndlessWorld.__cacheStats) EndlessWorld.__cacheStats.centroidBuilds++;
			point = buildRootCentroid(seed, x, y);
		}
		if (centroidCache.size >= CENTROID_CACHE_MAX) centroidCache.delete(centroidCache.keys().next().value);
		centroidCache.set(key, point);
		return point;
	}

	function fieldRoot(seed, rootX, rootY) {
		const key = rootCacheKey(seed, rootX, rootY);
		let data = fieldRootCache.get(key);
		if (data) {
			fieldRootCache.delete(key);
			fieldRootCache.set(key, data);
			return data;
		}
		if (EndlessWorld.__cacheStats) EndlessWorld.__cacheStats.detailBuilds++;
		const foldX = foldInteger(rootX);
		const foldY = foldInteger(rootY);
		const budgets = new Float64Array(ROOT_NODE_COUNT);
		const masses = new Float64Array(ROOT_NODE_COUNT);
		const centerX = new Float64Array(ROOT_NODE_COUNT);
		const centerY = new Float64Array(ROOT_NODE_COUNT);
		const planetCounts = new Uint8Array(ROOT_CHUNK_COUNT);
		const planetMasses = new Float64Array(ROOT_PLANET_SLOTS);
		const planetXs = new Float64Array(ROOT_PLANET_SLOTS);
		const planetYs = new Float64Array(ROOT_PLANET_SLOTS);
		budgets[0] = nominalRootMassFolded(seed, foldX, foldY);
		for (let level = 0; level < MAX_LEVEL; level++) {
			const width = 1 << level;
			const childWidth = width << 1;
			for (let y = 0; y < width; y++) {
				for (let x = 0; x < width; x++) {
					const parent = NODE_OFFSETS[level] + y * width + x;
					const childMasses = splitMassesFolded(seed, foldX, foldY, level, x, y, budgets[parent], 4);
					for (let i = 0; i < 4; i++) {
						const childX = x * 2 + (i & 1);
						const childY = y * 2 + (i >> 1);
						budgets[NODE_OFFSETS[level + 1] + childY * childWidth + childX] = childMasses[i];
					}
				}
			}
		}
		const leafOffset = NODE_OFFSETS[MAX_LEVEL];
		for (let y = 0; y < CHUNKS_PER_ROOT; y++) {
			for (let x = 0; x < CHUNKS_PER_ROOT; x++) {
				const leaf = y * CHUNKS_PER_ROOT + x;
				const nodeIndex = leafOffset + leaf;
				const count = 1 + hashFolded(seed, foldX, foldY, MAX_LEVEL, x, y, SALT_COUNT, 0) % 4;
				const massesForPlanets = splitMassesFolded(seed, foldX, foldY, MAX_LEVEL,
					x, y, budgets[nodeIndex], count);
				let mass = 0;
				let momentX = 0;
				let momentY = 0;
				planetCounts[leaf] = count;
				const positionPrefix = hashPrefix(seed, foldX, foldY, MAX_LEVEL, x, y, SALT_POSITION);
				for (let i = 0; i < count; i++) {
					const slot = leaf * 4 + i;
					const localX = CHUNK_SIZE * unitFromPrefix(positionPrefix, i * 2);
					const localY = CHUNK_SIZE * unitFromPrefix(positionPrefix, i * 2 + 1);
					const planetMass = massesForPlanets[i];
					const planetX = x * CHUNK_SIZE + localX;
					const planetY = y * CHUNK_SIZE + localY;
					planetMasses[slot] = planetMass;
					planetXs[slot] = planetX;
					planetYs[slot] = planetY;
					mass += planetMass;
					momentX += planetMass * planetX;
					momentY += planetMass * planetY;
				}
				masses[nodeIndex] = mass;
				centerX[nodeIndex] = momentX / mass;
				centerY[nodeIndex] = momentY / mass;
			}
		}
		for (let level = MAX_LEVEL - 1; level >= 0; level--) {
			const width = 1 << level;
			const childWidth = width << 1;
			for (let y = 0; y < width; y++) {
				for (let x = 0; x < width; x++) {
					const parent = NODE_OFFSETS[level] + y * width + x;
					let mass = 0;
					let momentX = 0;
					let momentY = 0;
					for (let i = 0; i < 4; i++) {
						const childX = x * 2 + (i & 1);
						const childY = y * 2 + (i >> 1);
						const child = NODE_OFFSETS[level + 1] + childY * childWidth + childX;
						mass += masses[child];
						momentX += masses[child] * centerX[child];
						momentY += masses[child] * centerY[child];
					}
					masses[parent] = mass;
					centerX[parent] = momentX / mass;
					centerY[parent] = momentY / mass;
				}
			}
		}
		data = { masses: masses, centerX: centerX, centerY: centerY,
			planetCounts: planetCounts, planetMasses: planetMasses, planetXs: planetXs, planetYs: planetYs };
		if (fieldRootCache.size >= FIELD_ROOT_CACHE_MAX) fieldRootCache.delete(fieldRootCache.keys().next().value);
		fieldRootCache.set(key, data);
		return data;
	}

	function root(seed, rootX, rootY) {
		checkRoot(rootX, rootY);
		const key = rootCacheKey(seed, rootX, rootY);
		let cached = rootCache.get(key);
		if (cached) return cached;
		const built = buildNode(seed >>> 0, rootX, rootY, 0, 0, 0,
			nominalRootMass(seed, rootX, rootY));
		if (rootCache.size >= ROOT_CACHE_MAX) {
			rootCache.delete(rootCache.keys().next().value);
		}
		rootCache.set(key, built);
		return built;
	}

	function findNode(rootNode, level, x, y) {
		if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 ||
			x >= (1 << level) || y >= (1 << level)) {
			throw new RangeError('EndlessWorld: node coordinates are outside their level');
		}
		let found = rootNode;
		for (let depth = 0; depth < level; depth++) {
			const shift = level - depth - 1;
			const childX = (x >>> shift) & 1;
			const childY = (y >>> shift) & 1;
			found = found.children[childY * 2 + childX];
		}
		return found;
	}

	function pathMass(seed, rootX, rootY, level, x, y) {
		if (!Number.isInteger(level) || level < 0 || level > MAX_LEVEL) {
			throw new RangeError('EndlessWorld: invalid hierarchy level');
		}
		return findNode(root(seed, rootX, rootY), level, x, y).mass;
	}

	function rootAddress(chunkX, chunkY) {
		if (!Number.isSafeInteger(chunkX) || !Number.isSafeInteger(chunkY)) {
			throw new RangeError('EndlessWorld: chunk addresses must be safe integers');
		}
		const rootX = Math.floor(chunkX / CHUNKS_PER_ROOT);
		const rootY = Math.floor(chunkY / CHUNKS_PER_ROOT);
		return {
			rootX: rootX,
			rootY: rootY,
			chunkX: chunkX - rootX * CHUNKS_PER_ROOT,
			chunkY: chunkY - rootY * CHUNKS_PER_ROOT
		};
	}

	function chunkRecord(seed, rootX, rootY, chunkX, chunkY, leaf) {
		return {
			id: String(seed >>> 0) + ':chunk:' +
				(rootX * CHUNKS_PER_ROOT + chunkX) + ',' +
				(rootY * CHUNKS_PER_ROOT + chunkY),
			chunkX: rootX * CHUNKS_PER_ROOT + chunkX,
			chunkY: rootY * CHUNKS_PER_ROOT + chunkY,
			rootX: rootX,
			rootY: rootY,
			localChunkX: chunkX,
			localChunkY: chunkY,
			mass: leaf.mass,
			planets: leaf.planets
		};
	}

	function chunkFromRoot(rootNode, chunkX, chunkY) {
		return chunkRecord(rootNode.seed, rootNode.rootX, rootNode.rootY,
			chunkX, chunkY, findNode(rootNode, MAX_LEVEL, chunkX, chunkY));
	}

	function chunk(seed, chunkX, chunkY) {
		const address = rootAddress(chunkX, chunkY);
		const generated = buildNode(seed >>> 0, address.rootX, address.rootY, 0, 0, 0,
			nominalRootMass(seed, address.rootX, address.rootY),
			{ x: address.chunkX, y: address.chunkY });
		return chunkRecord(seed, address.rootX, address.rootY,
			address.chunkX, address.chunkY, generated.targetNode);
	}

	/* 0.8.25 sliding residency: the roster rebuilds every time the active
	 * window follows the ship across a chunk seam, so it reads planets from
	 * the cached typed root (fieldRoot, LRU) instead of rebuilding the object
	 * tree `chunk()` builds. The records are field-identical to leafPlanets':
	 * same stable id, same mass, same chunk-local position — only the source
	 * cache differs. Returns [] when the count slot is empty. */
	function fastChunkPlanets(seed, chunkX, chunkY) {
		const address = rootAddress(chunkX, chunkY);
		const data = fieldRoot(seed, address.rootX, address.rootY);
		const leaf = address.chunkY * CHUNKS_PER_ROOT + address.chunkX;
		const count = data.planetCounts[leaf];
		const planets = [];
		const chunkBaseX = address.chunkX * CHUNK_SIZE;
		const chunkBaseY = address.chunkY * CHUNK_SIZE;
		for (let i = 0; i < count; i++) {
			const slot = leaf * 4 + i;
			planets.push({
				id: String(seed >>> 0) + ':' + address.rootX + ',' + address.rootY + ':' +
					address.chunkX + ',' + address.chunkY + ':' + i,
				rootX: address.rootX,
				rootY: address.rootY,
				chunkX: address.chunkX,
				chunkY: address.chunkY,
				item: i,
				mass: data.planetMasses[slot],
				localX: data.planetXs[slot] - chunkBaseX,
				localY: data.planetYs[slot] - chunkBaseY
			});
		}
		return planets;
	}

	function node(seed, rootX, rootY, level, x, y) {
		if (!Number.isInteger(level) || level < 0 || level > MAX_LEVEL) {
			throw new RangeError('EndlessWorld: invalid hierarchy level');
		}
		const found = findNode(root(seed, rootX, rootY), level, x, y);
		return {
			id: found.id,
			rootX: found.rootX,
			rootY: found.rootY,
			level: found.level,
			x: found.x,
			y: found.y,
			mass: found.mass,
			centerX: found.centerX,
			centerY: found.centerY,
			bounds: found.bounds
		};
	}

	function asinh(value) {
		return Math.asinh(value);
	}

	function sheetField(x0, y0, x1, y1, softening) {
		const soft2 = softening * softening;
		const x0Term = Math.sqrt(x0 * x0 + soft2);
		const x1Term = Math.sqrt(x1 * x1 + soft2);
		const y0Term = Math.sqrt(y0 * y0 + soft2);
		const y1Term = Math.sqrt(y1 * y1 + soft2);
		const integralX = asinh(y1 / x0Term) - asinh(y0 / x0Term) -
			asinh(y1 / x1Term) + asinh(y0 / x1Term);
		const integralY = asinh(x1 / y0Term) - asinh(x0 / y0Term) -
			asinh(x1 / y1Term) + asinh(x0 / y1Term);
		const scale = GRAVITY_MU * REFERENCE_DENSITY * MASS_TO_STRENGTH;
		return { x: scale * integralX, y: scale * integralY };
	}

	function addPointField(mass, x, y, gravityScale, soft2, out) {
		const inv = 1 / (x * x + y * y + soft2);
		const pull = GRAVITY_MU * gravityScale * mass * MASS_TO_STRENGTH * inv * Math.sqrt(inv);
		out.x += pull * x;
		out.y += pull * y;
	}

	function addPointFieldScaled(mass, x, y, gravityScale, soft2, scale, out) {
		const inv = 1 / (x * x + y * y + soft2);
		const pull = GRAVITY_MU * gravityScale * mass * MASS_TO_STRENGTH * inv * Math.sqrt(inv) * scale;
		out.x += pull * x;
		out.y += pull * y;
	}

	function accumulateAtLevel(rootNode, queryRootX, queryRootY, queryLocalX, queryLocalY,
			gravityScale, soft2, level, scale, out) {
		if (rootNode.level === level || rootNode.level === MAX_LEVEL) {
			if (rootNode.level === MAX_LEVEL) {
				for (let i = 0; i < rootNode.planets.length; i++) {
					const planet = rootNode.planets[i];
					const dx = (rootNode.rootX - queryRootX) * ROOT_SIZE +
						planet.chunkX * CHUNK_SIZE + planet.localX - queryLocalX;
					const dy = (rootNode.rootY - queryRootY) * ROOT_SIZE +
						planet.chunkY * CHUNK_SIZE + planet.localY - queryLocalY;
					addPointFieldScaled(planet.mass, dx, dy, gravityScale, soft2, scale, out);
				}
				return;
			}
			const dx = (rootNode.rootX - queryRootX) * ROOT_SIZE + rootNode.centerX - queryLocalX;
			const dy = (rootNode.rootY - queryRootY) * ROOT_SIZE + rootNode.centerY - queryLocalY;
			addPointFieldScaled(rootNode.mass, dx, dy, gravityScale, soft2, scale, out);
			return;
		}
		for (let i = 0; i < 4; i++) {
			accumulateAtLevel(rootNode.children[i], queryRootX, queryRootY,
				queryLocalX, queryLocalY, gravityScale, soft2, level, scale, out);
		}
	}

	function accumulateBlended(rootNode, queryRootX, queryRootY, queryLocalX, queryLocalY,
			gravityScale, soft2, lo, hi, frac, out) {
		if (frac <= 0 || lo === hi) {
			accumulateAtLevel(rootNode, queryRootX, queryRootY, queryLocalX, queryLocalY,
				gravityScale, soft2, lo, 1, out);
			return;
		}
		if (frac >= 1) {
			accumulateAtLevel(rootNode, queryRootX, queryRootY, queryLocalX, queryLocalY,
				gravityScale, soft2, hi, 1, out);
			return;
		}
		accumulateAtLevel(rootNode, queryRootX, queryRootY, queryLocalX, queryLocalY,
			gravityScale, soft2, lo, 1 - frac, out);
		accumulateAtLevel(rootNode, queryRootX, queryRootY, queryLocalX, queryLocalY,
			gravityScale, soft2, hi, frac, out);
	}

	function accumulateLevelFields(rootNode, queryRootX, queryRootY, queryLocalX, queryLocalY,
		gravityScale, soft2, fields) {
		if (rootNode.level === MAX_LEVEL) {
			for (let i = 0; i < rootNode.planets.length; i++) {
				const planet = rootNode.planets[i];
				const dx = (rootNode.rootX - queryRootX) * ROOT_SIZE +
					planet.chunkX * CHUNK_SIZE + planet.localX - queryLocalX;
				const dy = (rootNode.rootY - queryRootY) * ROOT_SIZE +
					planet.chunkY * CHUNK_SIZE + planet.localY - queryLocalY;
				addPointField(planet.mass, dx, dy, gravityScale, soft2, fields[MAX_LEVEL]);
			}
			return;
		}
		const dx = (rootNode.rootX - queryRootX) * ROOT_SIZE + rootNode.centerX - queryLocalX;
		const dy = (rootNode.rootY - queryRootY) * ROOT_SIZE + rootNode.centerY - queryLocalY;
		addPointField(rootNode.mass, dx, dy, gravityScale, soft2, fields[rootNode.level]);
		for (let i = 0; i < rootNode.children.length; i++) {
			accumulateLevelFields(rootNode.children[i], queryRootX, queryRootY,
				queryLocalX, queryLocalY, gravityScale, soft2, fields);
		}
	}

	function accumulateCompactLevel(data, sourceRootX, sourceRootY, queryRootX, queryRootY,
		queryLocalX, queryLocalY, gravityScale, soft2, level, scale, out) {
		const rootOffsetX = (sourceRootX - queryRootX) * ROOT_SIZE - queryLocalX;
		const rootOffsetY = (sourceRootY - queryRootY) * ROOT_SIZE - queryLocalY;
		if (level === MAX_LEVEL) {
			for (let leaf = 0; leaf < ROOT_CHUNK_COUNT; leaf++) {
				const count = data.planetCounts[leaf];
				const offset = leaf * 4;
				for (let i = 0; i < count; i++) {
					const slot = offset + i;
					addPointFieldScaled(data.planetMasses[slot],
						rootOffsetX + data.planetXs[slot], rootOffsetY + data.planetYs[slot],
						gravityScale, soft2, scale, out);
				}
			}
			return;
		}
		const width = 1 << level;
		const start = NODE_OFFSETS[level];
		const end = start + width * width;
		for (let node = start; node < end; node++) {
			addPointFieldScaled(data.masses[node], rootOffsetX + data.centerX[node],
				rootOffsetY + data.centerY[node], gravityScale, soft2, scale, out);
		}
	}

	function rootFieldBlended(seed, sourceRootX, sourceRootY, queryRootX, queryRootY,
			queryLocalX, queryLocalY, lo, hi, frac, options, output) {
		checkRoot(sourceRootX, sourceRootY);
		checkRoot(queryRootX, queryRootY);
		if (!Number.isFinite(queryLocalX) || !Number.isFinite(queryLocalY)) {
			throw new RangeError('EndlessWorld: query coordinates must be finite');
		}
		if (!Number.isInteger(lo) || !Number.isInteger(hi) || lo < 0 || hi > MAX_LEVEL || lo > hi) {
			throw new RangeError('EndlessWorld: invalid blended level range');
		}
		const settings = options || {};
		const gravityScale = Number.isFinite(settings.gravityScale) ? settings.gravityScale : 1;
		const softening = Number.isFinite(settings.softening) && settings.softening > 0
			? settings.softening : GRAVITY_SOFTENING;
		const soft2 = softening * softening;
		const out = output || { x: 0, y: 0 };
		out.x = 0;
		out.y = 0;
		const singlePoint = lo === 0 && (frac <= 0 || lo === hi);
		const data = singlePoint ? null : fieldRoot(seed, sourceRootX, sourceRootY);
		if (singlePoint) {
			const point = rootCentroid(seed, sourceRootX, sourceRootY);
			addPointFieldScaled(point.mass, (sourceRootX - queryRootX) * ROOT_SIZE - queryLocalX + point.x,
				(sourceRootY - queryRootY) * ROOT_SIZE - queryLocalY + point.y, gravityScale, soft2, 1, out);
		} else if (frac <= 0 || lo === hi) {
			accumulateCompactLevel(data, sourceRootX, sourceRootY, queryRootX, queryRootY,
				queryLocalX, queryLocalY, gravityScale, soft2, lo, 1, out);
		} else if (frac >= 1) {
			accumulateCompactLevel(data, sourceRootX, sourceRootY, queryRootX, queryRootY,
				queryLocalX, queryLocalY, gravityScale, soft2, hi, 1, out);
		} else {
			accumulateCompactLevel(data, sourceRootX, sourceRootY, queryRootX, queryRootY,
				queryLocalX, queryLocalY, gravityScale, soft2, lo, 1 - frac, out);
			accumulateCompactLevel(data, sourceRootX, sourceRootY, queryRootX, queryRootY,
				queryLocalX, queryLocalY, gravityScale, soft2, hi, frac, out);
		}
		/* `noSheet` (0.8.25): a caller that subtracts one reference sheet over
		 * the whole query window itself (the live field sums per-root sheets
		 * into exactly that union — the integral is additive over a rect
		 * partition) skips the per-root sheet here. The default path keeps the
		 * documented per-root reference subtraction unchanged. */
		if (!settings.noSheet) {
			const x0 = (sourceRootX - queryRootX) * ROOT_SIZE - queryLocalX;
			const y0 = (sourceRootY - queryRootY) * ROOT_SIZE - queryLocalY;
			const background = sheetField(x0, y0, x0 + ROOT_SIZE, y0 + ROOT_SIZE, softening);
			out.x -= gravityScale * background.x;
			out.y -= gravityScale * background.y;
		}
		return out;
	}

	function rootFieldLevels(seed, sourceRootX, sourceRootY, queryRootX, queryRootY,
		queryLocalX, queryLocalY, options) {
		checkRoot(sourceRootX, sourceRootY);
		checkRoot(queryRootX, queryRootY);
		if (!Number.isFinite(queryLocalX) || !Number.isFinite(queryLocalY)) {
			throw new RangeError('EndlessWorld: query coordinates must be finite');
		}
		const settings = options || {};
		const gravityScale = Number.isFinite(settings.gravityScale) ? settings.gravityScale : 1;
		const softening = Number.isFinite(settings.softening) && settings.softening > 0
			? settings.softening : GRAVITY_SOFTENING;
		const fields = [];
		for (let i = 0; i <= MAX_LEVEL; i++) fields.push({ x: 0, y: 0 });
		accumulateLevelFields(root(seed, sourceRootX, sourceRootY), queryRootX, queryRootY,
			queryLocalX, queryLocalY, gravityScale, softening * softening, fields);
		const x0 = (sourceRootX - queryRootX) * ROOT_SIZE - queryLocalX;
		const y0 = (sourceRootY - queryRootY) * ROOT_SIZE - queryLocalY;
		const background = sheetField(x0, y0, x0 + ROOT_SIZE, y0 + ROOT_SIZE, softening);
		for (let i = 0; i <= MAX_LEVEL; i++) {
			fields[i].x -= gravityScale * background.x;
			fields[i].y -= gravityScale * background.y;
		}
		return fields;
	}

	function rootField(seed, sourceRootX, sourceRootY, queryRootX, queryRootY,
		queryLocalX, queryLocalY, options) {
		const level = options && options.level !== undefined ? options.level : MAX_LEVEL;
		if (!Number.isInteger(level) || level < 0 || level > MAX_LEVEL) {
			throw new RangeError('EndlessWorld: invalid gravity source level');
		}
		return rootFieldLevels(seed, sourceRootX, sourceRootY, queryRootX, queryRootY,
			queryLocalX, queryLocalY, options)[level];
	}

	function nextSourceRoot(query) {
		const radius = query.radius;
		if (radius === 0) {
			if (!query.centerPending) {
				query.shellDone = true;
				return false;
			}
			query.centerPending = false;
			query.sourceRootX = query.queryRootX;
			query.sourceRootY = query.queryRootY;
			return true;
		}
		while (query.row <= radius) {
			if (query.row === -radius || query.row === radius) {
				if (query.column <= radius) {
					query.sourceRootX = query.queryRootX + query.column++;
					query.sourceRootY = query.queryRootY + query.row;
					return true;
				}
				query.row++;
				query.column = -radius;
				continue;
			}
			if (!query.innerEdge) {
				query.innerEdge = true;
				query.sourceRootX = query.queryRootX - radius;
				query.sourceRootY = query.queryRootY + query.row;
				return true;
			}
			query.innerEdge = false;
			query.sourceRootX = query.queryRootX + radius;
			query.sourceRootY = query.queryRootY + query.row++;
			return true;
		}
		query.shellDone = true;
		return false;
	}

	function addSourceRoot(query) {
		const dx = query.sourceRootX - query.queryRootX;
		const dy = query.sourceRootY - query.queryRootY;
		const distance = Math.hypot(dx + 0.5 - query.queryLocalX / ROOT_SIZE,
			dy + 0.5 - query.queryLocalY / ROOT_SIZE);
		const lod = Math.max(0, Math.min(MAX_LEVEL, MAX_LEVEL - Math.log2(Math.max(1, distance))));
		const lower = Math.floor(lod);
		const fraction = lod - lower;
		const upper = Math.min(MAX_LEVEL, lower + 1);
		/* The resumable query uses the same compact typed-root LOD evaluator as
		 * the live field. Per-root reference-sheet compensation keeps each
		 * shell contribution a density contrast; the compensation is applied
		 * here (not as one union subtraction) so the convergence tail sees
		 * exactly the same shell contributions as the documented oracle. */
		rootFieldBlended(query.seed, query.sourceRootX, query.sourceRootY,
			query.queryRootX, query.queryRootY, query.queryLocalX, query.queryLocalY,
			lower, upper, fraction, query.options, query.sourceField);
		const x0 = dx * ROOT_SIZE - query.queryLocalX;
		const y0 = dy * ROOT_SIZE - query.queryLocalY;
		const background = sheetField(x0, y0, x0 + ROOT_SIZE, y0 + ROOT_SIZE,
			query.options.softening);
		const scale = query.options.gravityScale;
		const x = query.sourceField.x - scale * background.x;
		const y = query.sourceField.y - scale * background.y;
		query.fieldX += x;
		query.fieldY += y;
		query.shellX += x;
		query.shellY += y;
		query.rootsProcessed++;
	}

	function finishShell(query) {
		const radius = query.radius;
		const norm = Math.hypot(query.shellX, query.shellY);
		query.shellNorms[radius % query.shellNorms.length] = norm;
		query.shellCount = Math.min(query.shellNorms.length, query.shellCount + 1);
		let recentMax = 0;
		for (let i = 0; i < query.shellCount; i++) {
			recentMax = Math.max(recentMax, query.shellNorms[i]);
		}
		query.tailEstimate = 4 * Math.max(1, radius) * recentMax;
		let blockChange = Infinity;
		if (radius >= 4) {
			const oldIndex = (radius - 4) % query.cumulativeX.length;
			blockChange = Math.hypot(query.fieldX - query.cumulativeX[oldIndex],
				query.fieldY - query.cumulativeY[oldIndex]);
		}
		query.cumulativeX[radius % query.cumulativeX.length] = query.fieldX;
		query.cumulativeY[radius % query.cumulativeY.length] = query.fieldY;
		if (radius >= 8 && query.shellCount === query.shellNorms.length &&
			query.tailEstimate <= query.tolerance && blockChange <= query.tolerance * 4) {
			query.stableBlocks++;
		} else query.stableBlocks = 0;
		query.done = query.stableBlocks >= 2;
		query.shellX = 0;
		query.shellY = 0;
		query.radius++;
		query.row = -query.radius;
		query.column = -query.radius;
		query.innerEdge = false;
		query.shellDone = false;
	}

	function createFieldQuery(seed, queryRootX, queryRootY, queryLocalX, queryLocalY, options) {
		checkRoot(queryRootX, queryRootY);
		if (!Number.isFinite(queryLocalX) || !Number.isFinite(queryLocalY)) {
			throw new RangeError('EndlessWorld: query coordinates must be finite');
		}
		const settings = options || {};
		const tolerance = Number.isFinite(settings.tolerance) && settings.tolerance > 0
			? settings.tolerance : DEFAULT_TAIL_TOLERANCE;
		const query = {
			seed: seed >>> 0,
			queryRootX: queryRootX,
			queryRootY: queryRootY,
			queryLocalX: queryLocalX,
			queryLocalY: queryLocalY,
			options: {
				gravityScale: Number.isFinite(settings.gravityScale) ? settings.gravityScale : 1,
				softening: Number.isFinite(settings.softening) && settings.softening > 0
					? settings.softening : GRAVITY_SOFTENING,
				noSheet: true
			},
			sourceField: { x: 0, y: 0 },
			tolerance: tolerance,
			radius: 0,
			row: 0,
			column: 0,
			innerEdge: false,
			centerPending: true,
			sourceRootX: 0,
			sourceRootY: 0,
			shellDone: false,
			shellX: 0,
			shellY: 0,
			fieldX: 0,
			fieldY: 0,
			rootsProcessed: 0,
			shellNorms: new Float64Array(8),
			shellCount: 0,
			cumulativeX: new Float64Array(5),
			cumulativeY: new Float64Array(5),
			tailEstimate: Infinity,
			stableBlocks: 0,
			done: false
		};
		query.step = function (rootBudget) {
			const budget = Number.isInteger(rootBudget) && rootBudget > 0 ? rootBudget : 1;
			let processed = 0;
			while (!query.done && processed < budget) {
				if (!nextSourceRoot(query)) {
					finishShell(query);
					continue;
				}
				addSourceRoot(query);
				processed++;
			}
			query.lastStepRoots = processed;
			return query;
		};
		return query;
	}

	/* 0.8.25 mutable per-planet deltas. Chunk content is immutable and is
	 * regenerated from the seed; anything a run can change is keyed by the
	 * stable planet id so it survives an unload/reload and can be saved as a
	 * compact list instead of a snapshot of the infinite world. */
	const DELTA_TYPES = {
		visited: 'boolean', revealed: 'boolean', practiceRevealed: 'boolean', developed: 'boolean',
		owner: 'string', stock: 'number', price: 'number', harvested: 'number'
	};
	const PLANET_ID = /^(\d+):(-?\d+),(-?\d+):(\d+),(\d+):(\d+)$/;
	const planetDeltas = new Map();

	function validDeltaValue(key, value) {
		if (!Object.hasOwn(DELTA_TYPES, key)) return false;
		const type = DELTA_TYPES[key];
		if (type === 'boolean') return typeof value === 'boolean';
		if (type === 'number') return typeof value === 'number' && Number.isFinite(value);
		return typeof value === 'string' && value.length <= 32 && /^[A-Za-z0-9_:.-]*$/.test(value);
	}

	function validDelta(id, patch) {
		if (typeof id !== 'string' || !PLANET_ID.test(id) || !patch ||
			typeof patch !== 'object' || Array.isArray(patch)) return false;
		for (const key of Object.keys(patch)) {
			if (!validDeltaValue(key, patch[key])) return false;
		}
		return true;
	}

	function validDeltaRows(rows) {
		if (!Array.isArray(rows)) return false;
		const seen = new Set();
		for (let i = 0; i < rows.length; i++) {
			const row = rows[i];
			if (!Array.isArray(row) || row.length !== 2 || !validDelta(row[0], row[1]) ||
				seen.has(row[0])) return false;
			seen.add(row[0]);
		}
		return true;
	}

	function planetDelta(id) {
		return planetDeltas.get(id) || null;
	}

	function setPlanetDelta(id, patch) {
		if (!validDelta(id, patch)) throw new RangeError('EndlessWorld: invalid planet delta');
		if (Object.keys(patch).length === 0) planetDeltas.delete(id);
		else planetDeltas.set(id, Object.assign({}, patch));
		return planetDelta(id);
	}

	function captureDeltas() {
		const rows = [];
		for (const entry of planetDeltas) rows.push([entry[0], Object.assign({}, entry[1])]);
		rows.sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
		return rows;
	}

	function restoreDeltas(rows) {
		if (!validDeltaRows(rows)) return false;
		planetDeltas.clear();
		for (let i = 0; i < rows.length; i++) {
			planetDeltas.set(rows[i][0], Object.assign({}, rows[i][1]));
		}
		return true;
	}

	function clearDeltas() {
		planetDeltas.clear();
	}

	/* the absolute chunk address a stable planet id belongs to */
	function planetChunk(id) {
		const parts = typeof id === 'string' ? PLANET_ID.exec(id) : null;
		if (!parts) return null;
		return [Number(parts[2]) * CHUNKS_PER_ROOT + Number(parts[4]),
			Number(parts[3]) * CHUNKS_PER_ROOT + Number(parts[5])];
	}

	const EndlessWorld = {
		CHUNK_SIZE: CHUNK_SIZE,
		CHUNKS_PER_ROOT: CHUNKS_PER_ROOT,
		ROOT_SIZE: ROOT_SIZE,
		MAX_LEVEL: MAX_LEVEL,
		REFERENCE_DENSITY: REFERENCE_DENSITY,
		MASS_TO_STRENGTH: MASS_TO_STRENGTH,
		DEFAULT_TAIL_TOLERANCE: DEFAULT_TAIL_TOLERANCE,
		FIELD_ROOT_CACHE_MAX: FIELD_ROOT_CACHE_MAX,
		rootAddress: rootAddress,
		rootMass: function (seed, rootX, rootY) { return root(seed, rootX, rootY).mass; },
		root: root,
		pathMass: pathMass,
		chunk: chunk,
		chunkFromRoot: chunkFromRoot,
		chunkPlanets: function (seed, rootX, rootY, chunkX, chunkY) {
			return chunk(seed, rootX * CHUNKS_PER_ROOT + chunkX,
				rootY * CHUNKS_PER_ROOT + chunkY).planets;
		},
		fastChunkPlanets: fastChunkPlanets,
		node: node,
		uniformSheetField: function (x0, y0, x1, y1, softening) {
			return sheetField(x0, y0, x1, y1,
				Number.isFinite(softening) && softening > 0 ? softening : GRAVITY_SOFTENING);
		},
		rootField: rootField,
		rootFieldLevels: rootFieldLevels,
		rootFieldBlended: rootFieldBlended,
		directRootField: rootField,
		createFieldQuery: createFieldQuery,
		clearRootCache: clearRootCache,
		planetDelta: planetDelta,
		setPlanetDelta: setPlanetDelta,
		validDeltaRows: validDeltaRows,
		captureDeltas: captureDeltas,
		restoreDeltas: restoreDeltas,
		clearDeltas: clearDeltas,
		planetChunk: planetChunk
	};
	if (typeof module !== 'undefined' && module.exports) module.exports = EndlessWorld;
	else scope.EndlessWorld = EndlessWorld;
})(typeof globalThis !== 'undefined' ? globalThis : this);
