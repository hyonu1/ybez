(() => {
    "use strict";

    const base = "./data/region_7/";
    const typeLabels = {
        BUS: "버스", FERRY: "여객선", AIR: "항공", RAIL: "철도", TRANSFER: "환승",
        RURAL: "농어촌버스", LOCAL_LONG: "관내원거리", EXTERNAL_ACCESS: "관외접근",
        UNCLASSIFIED_ACCESS: "접근(미분류)"
    };
    const modeForEdge = {
        BUS: "BUS", RAIL: "RAIL", UNCLASSIFIED_ACCESS: "UNCLASSIFIED_ACCESS",
        "직행": "BUS", "시외버스": "BUS", "고속버스": "BUS", "농어촌": "RURAL", "농어촌/항구": "RURAL",
        "선박": "FERRY", "항구": "FERRY", "항공": "AIR", "철도": "RAIL",
        "관외접근": "EXTERNAL_ACCESS", "관내원거리": "LOCAL_LONG"
    };
    const key = (a, b) => a + "__" + b;
    const isMoney = value => Number.isFinite(value) && value >= 0;
    const facilityName = label => String(label || "").replace(/\s*\([^()]+\)\s*$/, "").trim();
    const airportPrefix = "AIRPORT_IATA_";
    let pendingData;
    let facilityCatalog;
    let displayAliases = new Map();

    async function read(file) {
        if (globalThis.ybezStart) return globalThis.ybezStart.json(base + file);
        const response = await fetch(base + file, { cache: "no-store" });
        if (!response.ok) throw new Error(file + " HTTP " + response.status);
        return response.json();
    }

    function coordinates(db, id, edgeType, label) {
        if (!id) return null;
        const aliases = db.facilities.legacy_aliases?.[id];
        const displayId = aliases && (aliases[edgeType] ||
            (edgeType === "LOCAL_LONG" ? aliases["LOCAL_LONG:display_endpoint"] : null));
        const isSplit = Boolean(aliases);
        const facilityId = displayId || id;
        const reviewed = db.coordinates.facility_coordinates?.[facilityId];
        const facility = db.facilities.facilities[facilityId];
        const fixed = db.registry.nodes?.[facilityId] || db.registry.display_points?.[facilityId];
        const port = db.islands.ports?.[facilityId]?.original_port;
        const master = isSplit && !displayId ? null : db.master.nodes[facilityId];
        const node = facility && db.nodes.nodes[facility.node_id];
        for (const source of [reviewed, facility, fixed, master, port]) {
            const lat = source?.lat ?? source?.coordinate?.[0];
            const lng = source?.lng ?? source?.lon ?? source?.coordinate?.[1];
            if (Number.isFinite(lat) && Number.isFinite(lng)
                && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat !== 0 || lng !== 0)) {
                return { node_id: facilityId, administrative_node_id: node?.node_id,
                    name: label, lat, lng, svg: reviewed?.xy || null };
            }
        }
        return null;
    }

    function displayId(db, id, type) {
        const aliases = db.facilities.legacy_aliases?.[id];
        return aliases?.[type] ||
            (type === "LOCAL_LONG" ? aliases?.["LOCAL_LONG:display_endpoint"] : null) || id;
    }

    const displayFareKey = (type, from, to) => type + "|" + key(from, to);
    const routeTextKey = route => String(route || "").split(/\s*→\s*/)
        .map(part => facilityName(part).replace(/\s+/g, "")).join("→");

    function buildIndexes(db) {
        const names = new Map();
        const register = (name, id) => {
            if (typeof name === "string" && name.trim() && id && !names.has(name.trim()))
                names.set(name.trim(), id);
        };
        for (const [id, entity] of Object.entries(db.master.search_entities))
            if (entity.search_visible) register(entity.label, id);
        const origins = new Set();
        const localBusSearchIds = new Set(db.master.route_sim_origin_scope?.lv4_origins || []);
        const localTrunkLinks = new Set();
        for (const [pairId, record] of Object.entries(db.componentRoutes)) {
            const [a, b] = pairId.split("__");
            origins.add(a);
            register(record.origin, a);
            register(record.destination, b);
            if (record.status === "APPROVED" && localBusSearchIds.has(a) && localBusSearchIds.has(b)) {
                for (const choice of [record.primary, ...(record.alternates || [])]) {
                    for (const leg of choice?.semantic_legs || []) {
                        if (leg.edge_type === "BUS" && leg.from_node_id && leg.to_node_id)
                            localTrunkLinks.add(key(leg.from_node_id, leg.to_node_id));
                    }
                }
            }
        }
        for (const [id, item] of Object.entries(db.islands.search_entities)) {
            register(item.label || item.search_name, item.search_id || id);
        }

        for (const [id, entity] of Object.entries(db.master.search_entities)) {
            if (!entity.search_visible) continue;
            for (const alias of entity.display_aliases || []) register(alias, id);
        }

        const edges = new Map();
        const bustagoGeneral = new Map();
        for (const edge of db.edges) {
            const k = key(edge.from_facility_id, edge.to_facility_id);
            if (!edges.has(k)) edges.set(k, []);
            edges.get(k).push(edge);
            if (edge.provider === "BUSTAGO" && modeForEdge[edge.type] === "BUS" && edge.grade === "시외일반"
                && isMoney(edge.fare) && edge.fare > 0 && edge.from_code && edge.to_code) {
                const stopPair = key(String(edge.from_code).replace(/^BUSTAGO:/, ""), String(edge.to_code).replace(/^BUSTAGO:/, ""));
                if (!bustagoGeneral.has(stopPair)) bustagoGeneral.set(stopPair, []);
                bustagoGeneral.get(stopPair).push(edge);
            }
        }

        const islandPairs = new Map();
        for (const route of db.islands.routes) {
            const [from, to] = route.endpoints;
            register(from.search_name, from.search_id);
            register(to.search_name, to.search_id);
            islandPairs.set(key(from.search_id, to.search_id), route);
        }
        const references = new Map();
        displayAliases = new Map();
        for (const entry of db.display.reference_fares) {
            references.set(displayFareKey(entry.type, entry.from, entry.to), entry);
            for (const alias of entry.aliases || []) {
                displayAliases.set(entry.type + "|" + routeTextKey(alias), entry);
            }
        }
        const representativesBySearch = new Map();
        const localBusCandidates = new Map();
        const addLocalBusRepresentative = (searchId, facilityId) => {
            if (!localBusSearchIds.has(searchId) || db.facilities.facilities[facilityId]?.mode !== "BUS") return;
            if (!localBusCandidates.has(searchId)) localBusCandidates.set(searchId, new Set());
            localBusCandidates.get(searchId).add(facilityId);
        };
        for (const node of Object.values(db.nodes.nodes)) {
            for (const { search_id: searchId, facility_id: facilityId } of node.representatives || []) {
                const name = db.facilities.facilities[facilityId]?.name;
                if (!name) continue;
                if (!representativesBySearch.has(searchId)) representativesBySearch.set(searchId, new Set());
                representativesBySearch.get(searchId).add(name);
                if (node.mode === "BUS") addLocalBusRepresentative(searchId, facilityId);
            }
        }
        const declaredLocalBusIds = new Set(localBusCandidates.keys());
        for (const review of db.registry.location_review || []) {
            if (review.mode !== "BUS") continue;
            for (const searchId of review.representative_for || []) {
                if (!declaredLocalBusIds.has(searchId)) addLocalBusRepresentative(searchId, review.facility_id);
            }
        }
        const localBusRepresentatives = new Map();
        for (const [searchId, ids] of localBusCandidates) {
            if (ids.size === 1) localBusRepresentatives.set(searchId, ids.values().next().value);
        }
        const islandParents = new Map(Object.keys(db.master.island_rules)
            .map(id => [id, db.master.search_entities[id]])
            .filter(([, entity]) => entity?.parent_role_id && entity.geo_macro === "전남광주")
            .map(([id, entity]) => [id, entity.parent_role_id]));
        // Display uses the same registry and resolved facility IDs as the loaded route.
        // Display only. Inspect both directions of the already loaded facility index.
        // A missing or contradictory link must never become a free transfer by default.
        const captionLegs = new Map();
        for (const record of Object.values(db.componentRoutes)) {
            for (const choice of [record.primary,...(record.alternates || [])]) {
                for (const raw of choice?.semantic_legs || []) {
                    if (raw.leg_id && ["EXTERNAL_ACCESS","LOCAL_LONG","UNCLASSIFIED_ACCESS","TRANSFER"].includes(raw.edge_type))
                        captionLegs.set(raw.leg_id,raw);
                }
            }
        }
        function routeCaption(leg) {
            const type = leg.edge_type;
            if (!["LOCAL_LONG","UNCLASSIFIED_ACCESS","TRANSFER","EXTERNAL_ACCESS"].includes(type)) return null;
            const raw = captionLegs.get(leg.leg_id);
            if (raw?.actual_expense_input_required || leg.freeWandoRural || leg.jejuLocalAccess) return null;
            const target = raw?.policy_distance_target_node || db.coordinates.external_access_targets?.[raw?.to_search_id];
            const a = leg.connected_from_node_id || leg.from_node_id || target;
            const b = leg.connected_to_node_id || leg.to_node_id || target;
            const area = id => {
                const n = db.nodes.nodes[db.facilities.facilities[id]?.node_id];
                return countyKey(n?.province,n?.municipality) || countyKey(db.master.nodes[id]?.admin_area);
            };
            const left = area(a), right = area(b);
            if (!left || !right) return "unknown";
            const pair = [key(a,b),key(b,a)];
            const rows = pair.flatMap(k => edges.get(k) || []);
            const fares = rows.flatMap(e => [e,...(e.fare_options || [])]);
            const registered = pair.map(k => db.display.registered_local_fares?.[k]).find(r => r?.evidence);
            const paid = fares.some(r => r.fare > 0);
            const observed = raw?.amount_role === "OBSERVED_BUS_FARE" ||
                raw?.source_context?.source_evidence_ids?.some(id => /^(bustago|tmoney|kobus)_/i.test(id));
            if (type === "EXTERNAL_ACCESS") {
                if (!leg.externalReview) return observed ? "observed" : null;
                return left !== right && !observed && !registered && !paid && !leg.savedReferenceFare
                    ? "external" : "unknown";
            }
            if (left !== right || leg.sharedAccessFare) return "unknown";
            if (type === "LOCAL_LONG") {
                return observed && leg.savedReferenceFare > 0 &&
                    fares.some(r => r.fare === leg.savedReferenceFare) ? "local" : "unknown";
            }
            if (registered || paid || observed || leg.savedReferenceFare > 0 || leg.localAccessControl?.mode === "box") {
                return registered && leg.localAccessControl?.fare === registered.fare &&
                    rows.some(r => r.type === type) ? "local" : "unknown";
            }
            const hub = type === "TRANSFER" && leg.fare_rule === "FREE";
            const link = type === "UNCLASSIFIED_ACCESS" && raw?.actual_expense_input_required === false &&
                raw.amount_role === "LEGACY_ACCESS_UNCLASSIFIED" && leg.fare_rule === "USER_INPUT";
            // USER_INPUT also marks legacy links. A real expense entry takes precedence in both views.
            if (!(hub || link) || !rows.some(r => r.type === type && r.fare_policy === leg.fare_rule)) return "unknown";
            return "transfer";
        }
        facilityCatalog = Object.freeze({facilities:db.facilities.facilities, nodes:db.nodes.nodes, routeCaption,
            regionalBusRuns:legs => regionalBusRuns(db, legs),
            regionalBusGrades:(legs, rows) => regionalBusGrades(db, legs, rows),
            routes:db.componentRoutes, display:db.display, islandRoutes:db.islands.routes, masterNodes:db.master.nodes, searchNames:names.keys.bind(names), resolveId:(id,type) => displayId(db,id,type)});
        return { names, edges, bustagoGeneral, islandPairs, origins, references, representativesBySearch,
            islandParents, localBusSearchIds, localBusRepresentatives, localTrunkLinks, countyByFacility: new Map() };
    }

    function load() {
        if (!pendingData) {
            pendingData = Promise.all([
                read("connected_7.json"), read("edge_7.json"), read("island_to_island_routes.json"),
                read("sim_master.json"), read("nodes_7.json"), read("facilities.json"),
                read("map_coordinates.json"), read("fix04_facility_registry.json"),
                read("air_reference.json").catch(() => null), read("edge_display.json"), read("shared_fare.json"), read("fare_candidates.json"), read("approved_primary.json")
            ]).then(([connected, edges, islands, master, nodes, facilities, coordinates, registry, air, display, shared, fareDecisions, approved]) => {
                // Apply approved Index overrides in memory. Preserve the stored ALT list and source files.
                const routes = { ...connected.routes };
                for (const [id, primary] of Object.entries(approved)) {
                    if (routes[id]?.status === "APPROVED") routes[id] = { ...routes[id], primary };
                }
                connected = { ...connected, routes };
                const db = { connected, edges, islands, master, nodes, facilities, coordinates, registry, air, display };
                // An approved end-to-end choice may differ from the saved bus portion of another trip.
                db.componentRoutes = { ...connected.routes };
                for (const [pairId, primary] of Object.entries(connected.component_primaries || {})) {
                    db.componentRoutes[pairId] = { ...connected.routes[pairId], primary };
                }
                db.regionalFares = fareDecisions.regionalFares;
                db.fareDecisions = fareDecisions.directions;
                db.directPairs = fareDecisions.directPairs;
                db.pairedPrimary = fareDecisions.pairedPrimary;
                db.sharedFareDirections = new Set(shared.directions);
                return Object.assign(db, buildIndexes(db));
            }).catch(error => {
                pendingData = null;
                throw error;
            });
        }
        return pendingData;
    }

    // Exact references from the saved semantic leg ID to the site EDGE ID.
    const indexedEdgeIds = Object.freeze({
        "30aa82385f63b9ec": "EDGE_2217A64FF10C8C3C50",
        "1b409dda20a99a7d": "EDGE_2217A64FF10C8C3C50",
        "65c6fa2ead1cbd98": "EDGE_2217A64FF10C8C3C50",
        "8e64890eb822971c": "EDGE_2217A64FF10C8C3C50",
        "4210041464e0d183": "EDGE_2217A64FF10C8C3C50",
        "e4d4e1dcebc40973": "EDGE_2217A64FF10C8C3C50",
        "342b15e5279ef226": "EDGE_20444C505902875312",
        "18d0bffe4a6aa3dd": "EDGE_8514DF823DAED3B058",
        "cfce9145c6bbdf8d": "EDGE_529BF60482EE95F557",
        "19a3efabfaa18c64": "EDGE_23CE1B684690A43B11",
        "3ac30f12f61e7cd0": "EDGE_94E72578530D694DE7",
        "4e62d080172d252f": "EDGE_5704819EDD5B5D7671",
        "3aee72ac8e372302": "EDGE_DB7AC1B7F2CFE2B828",
        "4c7c35e1d4c9e747": "EDGE_DB7AC1B7F2CFE2B828",
        "2fadd5df546a300e": "EDGE_DB7AC1B7F2CFE2B828",
        "d5d064e121207138": "EDGE_CEF9739AAA60B27466",
        "d1de61808f86a197": "EDGE_6B9A4374BB2E45547F",
        "4dee52a93d2eea79": "EDGE_37D50964E3C18ABAD9",
        "c4d049793411aaa0": "EDGE_37D50964E3C18ABAD9",
        "9170c525c5393d7d": "EDGE_37D50964E3C18ABAD9",
        "de1b990b5bf20d91": "EDGE_37D50964E3C18ABAD9",
        "b05346dcb6a82e4f": "EDGE_37D50964E3C18ABAD9",
        "d30e9d24aa8e3a17": "EDGE_37D50964E3C18ABAD9",
        "d076a7b95d6bd685": "EDGE_37D50964E3C18ABAD9"
    });

    function edgeReferences(db, leg) {
        const candidates = db.edges.get(key(leg.from_node_id, leg.to_node_id)) || [];
        const evidence = leg.fare_provenance?.source_evidence_ids || leg.source_context?.source_evidence_ids || [];
        const matched = candidates.filter(edge =>
            leg.route_ref === edge.edge_id || evidence.includes(edge.evidence_id));
        if (matched.length) return matched.map(edge => edge.edge_id);
        const byMode = candidates.filter(edge => modeForEdge[edge.type] === leg.edge_type);
        const indexed = indexedEdgeIds[leg.leg_id];
        if (indexed && byMode.some(edge => edge.edge_id === indexed &&
            edge.grade === leg.fare_class && edge.fare === leg.amount &&
            leg.fare_provenance?.providers?.includes(edge.provider?.toLowerCase()))) return [indexed];
        return byMode.length === 1 ? [byMode[0].edge_id] : [];
    }

    const provinceNames = [
        ["전남", /^(?:전남광주통합특별시|전라남도|전남)/],
        ["전북", /^(?:전북특별자치도|전라북도|전북)/],
        ["충남", /^(?:충청남도|충남)/], ["충북", /^(?:충청북도|충북)/],
        ["경남", /^(?:경상남도|경남)/], ["경북", /^(?:경상북도|경북)/],
        ["경기", /^경기(?:도)?/], ["강원", /^강원(?:특별자치도|도)?/],
        ["제주", /^제주(?:특별자치도|도)?/],
        ["서울", /^서울(?:특별시)?/], ["부산", /^부산(?:광역시)?/],
        ["대구", /^대구(?:광역시)?/], ["인천", /^인천(?:광역시)?/],
        ["광주", /^광주(?:광역시)?/], ["대전", /^대전(?:광역시)?/],
        ["울산", /^울산(?:광역시)?/], ["세종", /^세종(?:특별자치시)?/]
    ];
    const metros = new Set(["서울", "부산", "대구", "인천", "광주", "대전", "울산", "세종"]);
    function countyKey(province, locality) {
        const text = String(province || "").trim();
        const match = provinceNames.find(([, pattern]) => pattern.test(text));
        if (!match) return null;
        const [area, pattern] = match;
        const city = String(locality || text.replace(pattern, "")).trim().split(/(?<=[시군])\s/)[0]
            .replace(/\s/g, "").replace(/[시군]$/, "");
        if (metros.has(area) && (!city || city === area || city.endsWith("구")))
            return area;
        return city ? area + "|" + city : null;
    }

    function county(db, id) {
        if (!id) return null;
        if (!db.countyByFacility.has(id)) {
            const facility = db.facilities.facilities[id];
            const node = db.nodes.nodes[facility?.node_id];
            const area = db.master.nodes[id]?.admin_area;
            db.countyByFacility.set(id, countyKey(area) || countyKey(node?.province, node?.municipality));
        }
        return db.countyByFacility.get(id);
    }

    function reverseLeg(leg) {
        return { ...leg, from_node_id: leg.to_node_id, to_node_id: leg.from_node_id,
            from_label: leg.to_label, to_label: leg.from_label,
            from_search_id: leg.to_search_id, to_search_id: leg.from_search_id };
    }

    const islandReverseTypes = new Set(["BUS", "TRANSFER", "RURAL", "FERRY", "AIR",
        "EXTERNAL_ACCESS", "LOCAL_LONG", "UNCLASSIFIED_ACCESS"]);
    function reverseIsSupported(choice, islandComposition = false) {
        const legs = choice?.semantic_legs || [];
        return legs.length > 0 && legs.every(leg => islandComposition
            ? islandReverseTypes.has(leg.edge_type)
            : leg.edge_type === "EXTERNAL_ACCESS" || ((leg.edge_type === "BUS" || leg.edge_type === "TRANSFER") && leg.settle_bucket === "MAIN_FARE"));
    }

    const providerLabels = {
        tmoney: "티머니", tmoneygo: "티머니GO", bustago: "버스타고",
        kobus: "코버스", korail: "코레일"
    };

    function fareProviders(providers) {
        return [...new Set((providers || []).filter(value => typeof value === "string")
            .map(value => value.trim()).filter(Boolean)
            .map(value => providerLabels[value.toLowerCase()] || value))];
    }

    function legSources(leg, providers) {
        if (providers.length) return providers;
        if (leg.source === "Route_Sim 사용자 지정 접근축") return ["Route_Sim"];
        const evidenceIds = [
            ...(leg.fare_provenance?.source_evidence_ids || []),
            ...(leg.source_context?.source_evidence_ids || [])
        ];
        const evidenceProviders = fareProviders(evidenceIds
            .map(id => String(id).split("_")[0].toLowerCase())
            .filter(id => Object.hasOwn(providerLabels, id)));
        if (evidenceProviders.length) return evidenceProviders;
        if (leg.edge_type === "TRANSFER" && leg.policy_ref === "YBEZ_HUB_TRANSFER")
            return ["여비이지 환승 기준"];
        const names = [];
        for (const source of String(leg.source || "").split(/\s*(?:\||·)\s*/)) {
            if (/^https?:\/\/bus\.jeju\.go\.kr\//i.test(source)) names.push("제주버스정보");
            else if (/^https?:\/\/(?:www\.)?komsa\.or\.kr\//i.test(source)) names.push("한국해양교통안전공단");
            else if (/^(?:공공데이터포털|경기도청|여수시|완도군|신안군|영광군|진도군|고흥군|목포연안여객선터미널|울릉크루즈|한국해운조합|한국해양교통안전공단|남해고속)(?=\s|$)/.test(source)) names.push(source);
        }
        return [...new Set(names)];
    }

    function routePlaces(db, labels, segments, origin, destination) {
        const canonical = value => {
            const id = db.names.get(value);
            return id ? (db.master.search_entities[id]?.label || db.islands.search_entities[id]?.label || value) : null;
        };
        const fromLabel = label => {
            const text = String(label || "").trim();
            const group = text.match(/\(([^()]+)\)$/)?.[1];
            const area = facilityName(text).replace(/(?:(?:종합|공용|공영|고속|시외|여객|국제)*(?:버스)?터미널|정류장|정류소|선착장|(?:국제)?공항|항|역)$/, "");
            return canonical(text) || (group && (canonical(group) || (/^[가-힣]+[읍면동리]$/.test(group) ? group : null)))
                || canonical(area);
        };
        const fromNode = id => {
            const master = db.master.nodes[id];
            const facility = db.facilities.facilities[id];
            const node = facility && db.nodes.nodes[facility.node_id];
            const area = String(master?.admin_area || "");
            const district = area.replace(/^(?:서울특별시|부산광역시|대구광역시|인천광역시|광주광역시|대전광역시|울산광역시|경기도|강원도|전라남도|전라북도|충청남도|충청북도|경상남도|경상북도|제주특별자치도|경기|충북|충남|전북|전남|경북|경남|강원|제주)\s*/, "");
            const emd = String(node?.emd || "");
            const municipality = String(node?.municipality || "");
            const province = String(node?.province || "").replace(/(?:특별시|광역시|특별자치시|특별자치도)$/, "");
            const city = municipality.match(/^(.+)시(?:\s+.+)?$/)?.[1];
            const knownMetro = /^(서울|부산|대구|인천|광주|대전|울산|세종|제주)$/.test(province);
            return fromLabel(master?.display_name) || canonical(emd) || canonical(emd.replace(/[읍면동]$/, ""))
                || canonical(municipality) || canonical(city) || canonical(municipality.replace(/군$/, ""))
                || canonical(area) || canonical(district) || (knownMetro ? canonical(province) : null);
        };
        const indexed = new Map();
        const endpoints = segments.flatMap(leg => [
            { label: leg.terminalFrom, node: leg.connected_from_node_id, leg, property: "fromPlace" },
            { label: leg.terminalTo, node: leg.connected_to_node_id, leg, property: "toPlace" }
        ]);
        for (const {label} of endpoints) {
            const name = fromLabel(label);
            if (name && !indexed.has(facilityName(label))) indexed.set(facilityName(label), name);
        }
        const originPlace = canonical(origin) || origin;
        const destinationPlace = canonical(destination) || destination;
        endpoints.forEach(({label, node, leg, property}, i) => {
            const endPlace = i === 0 ? originPlace : (i === endpoints.length - 1 ? destinationPlace : null);
            const name = (endPlace === "남악" ? endPlace : null) || fromLabel(label)
                || indexed.get(facilityName(label)) || endPlace || fromNode(node);
            leg[property] = name || null;
            if (name && !indexed.has(facilityName(label))) indexed.set(facilityName(label), name);
        });
        const names = labels.length ? labels.map((label, i) => {
            const terminalPlace = i === 0 ? originPlace : (i === labels.length - 1 ? destinationPlace : null);
            return (terminalPlace === "남악" ? terminalPlace : null) || fromLabel(label)
                || indexed.get(facilityName(label)) || terminalPlace;
        }) : [originPlace, destinationPlace];
        return names.map(name => name || "—").filter((name, i, list) => i === 0 || name !== list[i - 1]);
    }

    function mapSegmentsForRoute(db, segments, recordKey, combinedFare, reverse) {
        if (combinedFare && segments.length > 1) {
            const first = segments[0], last = segments.at(-1);
            return [{ ...first, to_node_id: last.to_node_id, toCoordinate: last.toCoordinate, toPlace: last.toPlace }];
        }
        if (reverse) return segments;
        if (recordKey === "R050__ISLAND_JN_03") {
            const ferry = segments.find(segment => segment.edge_type === "FERRY"
                && segment.connected_from_node_id === "ISLAND_FERRY:EORANJIN");
            if (ferry?.fromCoordinate) {
                // The collected access fare uses the Sanjeong stop. The map uses the named harbor.
                return segments.map(segment => segment.edge_type === "LOCAL_LONG"
                    && segment.connected_to_node_id === "NODE_0629" && facilityName(segment.terminalTo) === "어란진항"
                    ? { ...segment, toCoordinate: ferry.fromCoordinate, toPlace: ferry.fromPlace }
                    : segment);
            }
        }
        if (recordKey === "R022__R034") {
            const jido = coordinates(db, "NODE_0186", "RURAL", "지도터미널");
            if (jido) return segments.flatMap(segment => segment.edge_type === "RURAL"
                && segment.displayRoute?.split(" → ").includes("지도터미널") && segment.fromCoordinate && segment.toCoordinate
                ? [{ ...segment, toCoordinate: jido, toPlace: "지도" },
                    { ...segment, fromCoordinate: jido, fromPlace: "지도" }]
                : [segment]);
        }
        return segments;
    }

    function airReferenceFare(db, leg) {
        const { connected_from_node_id: fromId, connected_to_node_id: toId } = leg;
        if (!fromId?.startsWith(airportPrefix) || !toId?.startsWith(airportPrefix)) return null;
        const from = fromId.slice(airportPrefix.length), to = toId.slice(airportPrefix.length);
        const reference = db.air?.routes?.find(route => route.origin_iata === from && route.destination_iata === to
            && route.reference_only === true && route.settlement === "USER_INPUT");
        return isMoney(reference?.reference_fare) ? reference.reference_fare : null;
    }

    const busGradePairs = [["고속일반", "고속우등"], ["시외일반", "시외우등"]];

    function gradeChoice(leg, index) {
        const label = leg.default_option_label || leg.fare_class;
        const offers = [];
        for (const option of leg.fare_options || []) {
            if (!isMoney(option.amount) || !option.label) continue;
            const id = JSON.stringify([option.label, option.amount]);
            const same = offers.find(row => row.id === id);
            if (same) same.providers = [...new Set([...same.providers, ...(option.providers || [])])];
            else offers.push({ ...option, providers: [...(option.providers || [])], id });
        }
        if (!offers.length) return null;
        if (leg.selection_required && !isMoney(leg.amount)) {
            return { savedOffers: offers, defaultOffer: null, defaultGrade: null, requiresOffer: true,
                segmentIndex: index, from: leg.from_label, to: leg.to_label, gen: 0, pre: 0,
                sourceLabel: leg.source || "Connected" };
        }
        const selected = offers.find(row => row.label === label && row.amount === leg.amount)
            || { label, amount: leg.amount, providers: leg.fare_provenance?.providers, id: null };
        const defaultGrade = busGrade(label) === "general" ? "gen" : "pre";
        const asGrade = row => busGrade(row.label) === "general" ? "gen" : "pre";
        const opposite = offers.find(row => asGrade(row) !== defaultGrade);
        const gen = defaultGrade === "gen" ? selected : opposite || selected;
        const pre = defaultGrade === "pre" ? selected : opposite || selected;
        return {
            savedOffers: offers, defaultOffer: selected.id,
            segmentIndex: index, from: leg.from_label, to: leg.to_label, defaultGrade,
            gen: gen.amount, pre: pre.amount, genLabel: gen.label, preLabel: pre.label,
            genProviders: fareProviders(gen.providers), preProviders: fareProviders(pre.providers),
            sourceLabel: leg.source || "Connected"
        };
    }


    // Use the connected leg's saved price for its own grade. Other grades use
    // the highest-ranked provider that published a price for that grade.
    function regionalGradeFare(leg, seg, grade) {
        const offers = (seg?.savedOffers || []).filter(row => busGrade(row.label) === grade);
        const savedGrade = busGrade(leg.fareClass) || busGrade(seg?.defaultGrade === "gen" ? seg.genLabel : seg?.preLabel);
        const key = grade === "general" ? "gen" : "pre";
        if (grade === savedGrade && isMoney(leg.fare)) {
            const matching = offers.find(row => row.amount === leg.fare && row.id === seg.defaultOffer)
                || offers.find(row => row.amount === leg.fare);
            return { amount:leg.fare, value:matching?.id || key };
        }
        if (!offers.length) return null;
        let candidates = offers;
        for (const source of ["kobus", "bustago", "tmoney"]) {
            const published = offers.filter(row => row.providers?.includes(source));
            if (published.length) { candidates = published; break; }
        }
        const prices = new Set(candidates.map(row => row.amount));
        if (prices.size > 1) return { amount:null };
        return { amount:candidates[0].amount, value:candidates[0].id };
    }

    function regionalBusRuns(db, legs) {
        const local = id => {
            const area = county(db, id)?.split("|")[0];
            return area === "전남" || area === "광주";
        };
        const isBus = leg => leg.edge_type === "BUS"
            && local(leg.connected_from_node_id) && local(leg.connected_to_node_id);
        const groups = [];
        for (let start = 0; start < legs.length;) {
            if (!isBus(legs[start])) { start++; continue; }
            let end = start + 1;
            while (end < legs.length && !legs[end].visitStart && isBus(legs[end])) end++;
            if (end - start >= 2) groups.push({ start, end, from:legs[start].terminalFrom, to:legs[end - 1].terminalTo });
            start = end;
        }
        return groups;
    }

    function regionalBusGrades(db, legs, gradeRows) {
        const rows = new Map(gradeRows.map((seg, idx) => [seg.segmentIndex, {seg, idx}]));
        return regionalBusRuns(db, legs).map(group => {
            const { start, end } = group;
            const members = legs.slice(start, end).map((leg, i) => {
                const row = rows.get(start + i);
                const general = regionalGradeFare(leg, row?.seg, "general");
                const deluxe = regionalGradeFare(leg, row?.seg, "deluxe") || general;
                return { row, general, deluxe };
            });
            const choices = [];
            for (const grade of ["general", "deluxe"]) {
                if (!members.every(member => isMoney(member[grade]?.amount))) continue;
                const total = members.reduce((sum, member) => sum + member[grade].amount, 0);
                const selections = members.filter(m => m.row).map(m => ({...m.row, ...m[grade]}));
                choices.push({ grade, total, selections });
            }
            const selectable = choices.length === 2 && choices[0].total !== choices[1].total;
            return { ...group, choices, selectable };
        });
    }

    function countedLeg(leg, seen) {
        if (leg.autosum_allowed !== true || !isMoney(leg.amount) || leg.edge_type === "FERRY" ||
            leg.amount_role === "REFERENCE_ONLY" || leg.amount_role === "REVIEW_REFERENCE") return false;
        const from = leg.from_node_id || leg.from_label;
        const to = leg.to_node_id || leg.to_label;
        const legKey = from && to ? key(from, to) : leg.leg_id;
        if (legKey && seen.has(legKey)) return false;
        if (legKey) seen.add(legKey);
        return true;
    }

    function storedDistance(leg) {
        const distance = leg.edge_type === "EXTERNAL_ACCESS"
            ? leg.policy_straight_distance_km
            : leg.distance_km ?? leg.source_context?.distance_km;
        return Number.isFinite(distance) && distance >= 0 ? distance : null;
    }

    function jejuLocalAccess(leg) {
        return leg.edge_type === "BUS" && leg.amount_role === "VERIFIED_LOCAL_ACCESS"
            && leg.transport_mode === "LOCAL_BUS" && leg.leg_role === "LAND_ACCESS"
            && leg.settle_bucket === "ACCESS_FARE";
    }

    function accessDestination(db, leg) {
        if (leg.edge_type !== "EXTERNAL_ACCESS" || leg.fare_rule !== "USER_INPUT") return null;
        const id = leg.to_node_id || leg.policy_distance_target_node;
        const search = db.master.search_entities[leg.to_search_id];
        const savedTerminal = search?.destination_terminal;
        const savedName = db.facilities.facilities[id]?.name || db.master.nodes[id]?.display_name
            || (typeof savedTerminal === "string" ? savedTerminal : savedTerminal?.name);
        if (savedName && (id || savedName !== leg.to_label)) return savedName;

        const representativeNames = db.representativesBySearch.get(leg.to_search_id);
        if (representativeNames?.size === 1) return representativeNames.values().next().value;
        return db.display.access_destinations?.[leg.to_search_id]?.name || leg.to_label;
    }

    function toSegment(db, leg, originalLeg, reverse, counted) {
        const kind = ({ FERRY: "ferry", AIR: "air", RAIL: "rail", TRANSFER: "hub_transfer", BUS: "bus" })[leg.edge_type] || "access";
        const amount = leg.edge_type !== "FERRY" && isMoney(leg.amount) ? leg.amount : null;
        const actualExpense = leg.edge_type === "FERRY" || leg.actual_expense_input_required === true || leg.fare_rule === "USER_INPUT";
        const isReference = !counted && leg.edge_type !== "FERRY" && isMoney(leg.reference_amount ?? leg.amount);
        const fromId = displayId(db, leg.from_node_id, leg.edge_type);
        // Some saved access legs have a separate policy target. Use its point only
        // when a facility registry record verifies that exact destination.
        const policyTarget = leg.edge_type === "EXTERNAL_ACCESS" ? leg.policy_distance_target_node : null;
        const verifiedTarget = db.facilities.facilities[policyTarget]?.location_status === "REGISTRY_VERIFIED"
            ? policyTarget : null;
        const toNode = leg.to_node_id || verifiedTarget;
        const toId = displayId(db, toNode, leg.edge_type);
        const fromCoordinate = coordinates(db, leg.from_node_id, leg.edge_type, leg.from_label);
        const mappedTarget = leg.edge_type === "EXTERNAL_ACCESS"
            ? db.coordinates.external_access_targets?.[leg.to_search_id] : null;
        const toCoordinate = coordinates(db, toNode || mappedTarget, leg.edge_type, leg.to_label);
        const fareKind = typeLabels[leg.edge_type] || leg.edge_type;
        const source = leg.source || "Connected";
        const recordedProviders = fareProviders(leg.fare_provenance?.providers);
        const providers = recordedProviders.length ? recordedProviders
            : (Object.hasOwn(providerLabels, source.toLowerCase()) ? fareProviders([source]) : []);
        const savedReferenceFare = leg.reference_amount ?? leg.amount;
        return {
            from: leg.from_label, to: leg.to_label, terminalFrom: leg.from_label, terminalTo: leg.to_label,
            from_node: fromId, to_node: toId, from_node_id: fromId, to_node_id: toId,
            connected_from_node_id: leg.from_node_id, connected_to_node_id: leg.to_node_id,
            fromCoordinate, toCoordinate, leg_id: leg.leg_id, route_ref: leg.route_ref,
            edge_ids: edgeReferences(db, originalLeg), edge_type: leg.edge_type, fare_rule: leg.fare_rule,
            transport_mode: leg.transport_mode,
            settle_bucket: leg.settle_bucket, kind,
            segment_type: kind === "hub_transfer" ? kind : leg.edge_type === "FERRY" ? "ferry" : "fare",
            fare: amount, gen: amount, pre: amount, fare_counted: counted,
            fareClass: leg.fare_class, fareType: leg.fare_class || fareKind,
            grade: leg.canonical_grade, gradeSelectable: false, referenceReverse: reverse || leg.referenceReverse === true,
            actual_expense_input_required: actualExpense,
            distanceKm: storedDistance(leg),
            distanceRequired: !["BUS", "AIR", "RAIL"].includes(leg.edge_type) || jejuLocalAccess(leg),
            jejuLocalAccess: jejuLocalAccess(leg),
            externalReview: leg.edge_type === "EXTERNAL_ACCESS" && leg.fare_rule === "USER_INPUT",
            recommendationFare: isMoney(leg.policy_recommendation_krw) ? leg.policy_recommendation_krw : null,
            accessDestination: accessDestination(db, leg),
            referenceFare: isReference ? savedReferenceFare : null,
            savedReferenceFare: isMoney(savedReferenceFare) ? savedReferenceFare : null,
            freeWandoRural: leg.fare_basis === "FARE_WANDO_RURAL_FREE_ALL",
            countyResidentFare: isMoney(leg.county_resident_amount) ? leg.county_resident_amount : null,
            displaySources: legSources(leg, providers),
            edgeLabel: leg.amount_role === "OBSERVED_BUS_FARE" ? "버스" : fareKind,
            evidence: leg.fare_provenance?.source_evidence_ids || [],
            source, sourceLabel: source,
            providers,
            note: isReference ? fareKind + " 참고 운임" : (actualExpense ? fareKind + " 실비 입력" : null)
        };
    }

    function reverseDisplaySegment(segment) {
        return {
            ...segment,
            from: segment.to, to: segment.from,
            terminalFrom: segment.terminalTo, terminalTo: segment.terminalFrom,
            from_node: segment.to_node, to_node: segment.from_node,
            from_node_id: segment.to_node_id, to_node_id: segment.from_node_id,
            connected_from_node_id: segment.connected_to_node_id,
            connected_to_node_id: segment.connected_from_node_id,
            fromCoordinate: segment.toCoordinate, toCoordinate: segment.fromCoordinate,
            accessDestination: segment.externalReview ? segment.terminalFrom : segment.accessDestination
        };
    }

    const bridgeGroups = [
        ["노화", "보길"], ["장산", "하의"], ["자은", "암태", "팔금", "안좌"],
        ["완도", "군외", "신지", "고금", "약산"]
    ];

    function localAccessControl(db, leg, origin, destination, pairedAccess) {
        if (!["UNCLASSIFIED_ACCESS", "LOCAL_LONG", "RURAL"].includes(leg.edge_type)) return null;
        if (leg.edge_type === "RURAL" && leg.savedReferenceFare === 0 && leg.freeWandoRural)
            return { mode: "none" };
        const start = leg.connected_from_node_id;
        const end = leg.connected_to_node_id;
        const admin = id => db.nodes.nodes[db.facilities.facilities[id]?.node_id];
        const left = admin(start), right = admin(end);
        const registered = db.display.registered_local_fares;
        const price = registered?.[key(start, end)]?.fare
            ?? ((leg.edge_type === "UNCLASSIFIED_ACCESS" || pairedAccess?.has([start, end].sort().join("__"))) ? registered?.[key(end, start)]?.fare : null);
        const sameCounty = left?.municipality && right?.municipality
            ? left.municipality === right.municipality && countyKey(left.province, left.municipality) === countyKey(right.province, right.municipality)
            : county(db, start) && county(db, start) === county(db, end);
        if (!sameCounty && !price) return null;
        const district = value => String(value || "").replace(/[읍면]$/, "");
        const bridged = bridgeGroups.some(group => (group.includes(origin) || group.includes(destination))
            && group.includes(district(left?.emd)) && group.includes(district(right?.emd))
            && left.emd !== right.emd);
        if (bridged) return { mode: "none" };
        const saved = leg.savedReferenceFare;
        const fare = saved > 0 ? saved : leg.edge_type === "UNCLASSIFIED_ACCESS" ? price : null;
        if (!(fare > 0)) return { mode: "none" };
        return leg.edge_type === "RURAL" ? null : { mode: "box", fare };
    }

    // Product references are restricted to the approved search pairs' PRIMARY.
    const primaryInputs = new WeakMap();
    function oriented(entry) {
        return entry.backward ? reverseLeg(entry.original) : entry.original;
    }

    function applyDirectProducts(db, ordered, patches, grade) {
        const output = ordered.slice();
        for (const p of [...patches].reverse()) {
            if (!p.code) continue;
            const first = oriented(ordered[p.start]), last = oriented(ordered[p.end]);
            const from = p.fromId || first.from_node_id, to = p.toId || last.to_node_id;
            if ([from, to].sort().join("__") !== p.code) continue;
            if (p.expected && !p.expected.every(([mode, a, b], offset) => { const x = ordered[p.start + offset]; if (!x) return false; const leg = oriented(x); return leg.edge_type === mode && leg.from_node_id === a && leg.to_node_id === b; })) continue;
            const offers = db.directPairs.products[p.code];
            if (!offers?.length) continue;
            if (!p.shortcut) {
                const row = ordered[p.start];
                output[p.start] = { ...row, original: { ...row.original, fare_options: offers } };
                continue;
            }
            const asGrade = opt => busGrade(opt.label) === "general" ? "gen" : "pre";
            const chosen = offers.filter(opt => asGrade(opt) === grade);
            const choices = chosen.length ? chosen : offers;
            const saved = db.directPairs.defaults[p.code];
            const selected = offers.find(opt => saved && opt.label === saved[0] && opt.amount === saved[1])
                || (choices.length === 1 ? choices[0] : null);
            const label = id => db.facilities.facilities[id]?.name || db.master.nodes[id]?.display_name || id;
            const evidence = selected || {};
            const leg = { leg_id: p.code, leg_role: "MAINLINE", edge_type: "BUS", settle_bucket: "MAIN_FARE",
                transport_mode: "INTERCITY_BUS", fare_rule: "FIXED", amount_role: "OBSERVED_BUS_FARE",
                amount_basis: "ONEWAY", autosum_allowed: true, display_mode: "NORMAL",
                from_node_id: from, to_node_id: to,
                from_label: p.fromLabel || (first.from_node_id === from ? first.from_label : label(from)),
                to_label: p.toLabel || (last.to_node_id === to ? last.to_label : label(to)),
                from_search_id: first.from_search_id, to_search_id: last.to_search_id,
                route_ref: from + ">" + to, source: "FARECOLLECTOR_OCT2026_OBSERVED_ADULT",
                direct_first: true, amount: selected?.amount ?? null, fare_class: selected?.label ?? null,
                default_option_label: selected?.label ?? null, fare_options: offers,
                selection_required: !selected, fare_provenance: { providers: evidence.providers || [],
                    source_evidence_ids: evidence.source_evidence_ids || [],
                    service_dates: evidence.service_dates || [] } };
            output.splice(p.start, p.end - p.start + 1, { original: leg, backward: false });
        }
        return output;
    }
    // Only the verified fare conflicts. Keep each grade and its evidence in the source ledger.
    const reconciledBusPairs = new Set([
        "NODE_0166__NODE_0171", "NODE_0171__NODE_0197", "NODE_0177__NODE_0181",
        "NODE_0178__NODE_0187", "NODE_0178__NODE_0188", "NODE_0166__NODE_0197"
    ]);
    function referenceLeg(db, leg) {
        // L0214 is the approved fare in either orientation of this facility pair.
        const obs = db.regionalFares?.observations?.L0214;
        if (obs && leg.edge_type === obs.edge_type && leg.canonical_grade === obs.canonical_grade
            && leg.fare_class === obs.fare_class && leg.amount !== obs.amount
            && ((leg.from_node_id === obs.from_node_id && leg.to_node_id === obs.to_node_id)
                || (leg.from_node_id === obs.to_node_id && leg.to_node_id === obs.from_node_id))) {
            const { amount, source, route_ref, fare_provenance } = obs;
            const option = { ...fare_provenance, amount, label: obs.fare_class };
            return { ...leg, amount, source, route_ref, fare_provenance, source_context: fare_provenance,
                fare_options: [option, ...(leg.fare_options || []).filter(o => o.label !== option.label)] };
        }
        if (leg.edge_type !== "BUS" || !leg.fare_options?.length || leg.selection_required) return leg;
        const pair = [leg.from_node_id, leg.to_node_id].sort().join("__");
        if (!reconciledBusPairs.has(pair)) return leg;
        const byLabel = new Map();
        for (const option of leg.fare_options) {
            if (!(option.amount > 0) || !option.label) continue;
            const old = byLabel.get(option.label);
            if (!old || option.amount < old.amount) byLabel.set(option.label, option);
        }
        // Gangjin–Jangheung has both grades. Open on ordinary in both directions.
        const label = pair === "NODE_0166__NODE_0197" ? "시외일반" : leg.default_option_label || leg.fare_class;
        const pick = byLabel.get(label);
        if (!pick) return leg;
        return { ...leg, amount: pick.amount, fare_class: label, default_option_label: label,
            fare_options: leg.fare_options.filter(o => byLabel.get(o.label)?.amount === o.amount),
            fare_provenance: { ...leg.fare_provenance, ...pick } };
    }

    function materialize(db, choice, origin, destination, reverse, recordKey, grade, alternates, parts, patches) {
        const scope = db.directPairs?.directions[key(db.names.get(origin), db.names.get(destination))];
        const originalArgs = scope && !patches ? [db, choice, origin, destination, reverse, recordKey, grade, alternates, parts, scope] : null;
        const pairedAccess = patches && new Set(patches.filter(p => p.local).map(p => p.local));
        const savedLegs = choice.semantic_legs || [];
        let ordered = parts
            ? parts.flatMap(part => (part.reverse ? [...part.choice.semantic_legs].reverse() : part.choice.semantic_legs)
                .map(original => ({ original, backward: part.reverse })))
            : (reverse ? [...savedLegs].reverse() : savedLegs).map(original => ({ original, backward: reverse }));
        if (patches) {
            ordered = applyDirectProducts(db, ordered, patches, grade);
            if (patches.some(p => p.shortcut)) {
                const rows = ordered.map(oriented);
                choice = { ...choice, node_path: [rows[0].from_node_id, ...rows.map(s => s.to_node_id)],
                    final_path: [rows[0].from_label, ...rows.map(s => s.to_label)] };
                reverse = false;
                parts = null;
            }
        }
        const seen = new Set();
        const gradeChoiceSegments = [];
        const areaSegments = ordered.map(({ original, backward }, index) => {
            original = referenceLeg(db, original);
            const leg = backward ? reverseLeg(original) : original;
            const counted = countedLeg(leg, seen);
            const pair = counted || leg.selection_required ? gradeChoice(leg, index) : null;
            if (pair) gradeChoiceSegments.push(pair);
            if (parts && backward) return reverseDisplaySegment(toSegment(db, original, original, true, counted));
            return toSegment(db, leg, original, backward, counted);
        });
        if (db.sharedFareDirections.has(key(db.names.get(origin), db.names.get(destination)))) {
            for (let i = 1; i < areaSegments.length; i++) {
                const pair = [areaSegments[i - 1], areaSegments[i]];
                const bus = pair.find(leg => leg.edge_type === "BUS" && leg.fare_counted);
                const access = pair.find(leg => leg.edge_type === "LOCAL_LONG" && !leg.fare_counted);
                if (bus && access && bus.fare > 0 && bus.fare === access.savedReferenceFare
                    && bus.connected_from_node_id === access.connected_to_node_id
                    && bus.connected_to_node_id === access.connected_from_node_id) {
                    bus.sharedAccessFare = access.sharedAccessFare = true;
                }
            }
        }
        const charged = areaSegments.filter(segment => segment.fare_counted);
        const oneWayFare = charged.length ? charged.reduce((sum, segment) => sum + segment.fare, 0) : null;
        const firstPair = gradeChoiceSegments[0];
        const gradeSegmentOverride = firstPair ? {
            ...firstPair,
            gen: oneWayFare + gradeChoiceSegments.reduce((sum, seg) => sum + seg.gen - areaSegments[seg.segmentIndex].fare, 0),
            pre: oneWayFare + gradeChoiceSegments.reduce((sum, seg) => sum + seg.pre - areaSegments[seg.segmentIndex].fare, 0),
            segmentGen: firstPair.gen, segmentPre: firstPair.pre,
            areaPairKey: reverse ? key(destination, origin) + "|reverse" : recordKey,
            fixedExtra: 0, r5WholeRouteGradeTotal: true, gradeChoiceSegments
        } : null;
        const path = reverse ? [...(choice.node_path || [])].reverse() : (choice.node_path || []);
        const savedLabels = choice.final_path || [];
        const labels = reverse ? [...savedLabels].reverse() : savedLabels;
        const terminal = labels.join(" → ") || origin + " → " + destination;
        const lastFacility = areaSegments.at(-1)?.terminalTo;
        const displayedTerminal = lastFacility && labels.at(-1) === destination
            ? [...labels.slice(0, -1), lastFacility].join(" → ") : terminal;
        for (const segment of areaSegments) {
            if (segment.edge_type !== "RURAL") continue;
            const from = labels.indexOf(segment.terminalFrom);
            const to = labels.indexOf(segment.terminalTo, from + 1);
            if (from >= 0 && to > from) segment.displayRoute = labels.slice(from, to + 1).join(" → ");
        }
        const localQuery = [origin, destination].every(name =>
            db.master.search_entities[db.names.get(name)]?.geo_macro === "전남광주");
        if (localQuery) {
            for (const leg of areaSegments) {
                const control = localAccessControl(db, leg, origin, destination, pairedAccess);
                if (control) leg.localAccessControl = control;
            }
        }
        const combinedFare = recordKey === "R050__R023" && !reverse;
        const placeNames = routePlaces(db, labels, areaSegments, origin, destination);
        if (combinedFare) placeNames.splice(1, placeNames.length - 2);
        for (const leg of areaSegments) {
            const originalDirection = parts && leg.referenceReverse
                ? { connected_from_node_id: leg.connected_to_node_id, connected_to_node_id: leg.connected_from_node_id }
                : leg;
            if (leg.edge_type === "AIR" && leg.savedReferenceFare == null)
                leg.displayReferenceFare = airReferenceFare(db, originalDirection);
            const reference = db.references.get(displayFareKey(leg.edge_type,
                originalDirection.connected_from_node_id, originalDirection.connected_to_node_id));
            if (reference) leg.displayReferenceValues = reference.referenceValues;
        }
        // Keep the carrier evidence on the map copy only. Fare rows keep their saved source and type.
        const mapLegs = areaSegments.map((segment, index) => {
            const { original } = ordered[index];
            if (original.edge_type !== "EXTERNAL_ACCESS" || original.amount_role !== "OBSERVED_BUS_FARE") return segment;
            const ids = [...(original.source_context?.source_evidence_ids || []),
                ...(original.fare_provenance?.source_evidence_ids || [])];
            return ids.some(id => /^(tmoney|bustago)_.+/i.test(id))
                ? { ...segment, observedBusFareEvidence: true } : segment;
        });
        let legOffset = 0;
        const mapSegments = parts ? parts.flatMap(part => {
            const end = legOffset + part.choice.semantic_legs.length;
            const partSegments = mapLegs.slice(legOffset, end);
            legOffset = end;
            return mapSegmentsForRoute(db, partSegments, part.key, part.key === "R050__R023" && !part.reverse, part.reverse);
        }) : mapSegmentsForRoute(db, mapLegs, recordKey, combinedFare, reverse);
        const main = charged.map(segment => ({
            ...segment, kind: "main", side: "main", included_in_main_fare: true,
            segment_key: segment.leg_id || key(segment.from_node_id, segment.to_node_id)
        }));
        const missingMapNodes = [...new Set(mapSegments.flatMap(segment => [
            !segment.fromCoordinate && segment.from_node_id, !segment.toCoordinate && segment.to_node_id
        ]).filter(Boolean))];
        const result = {
            routeLabel: terminal, mainRouteLabel: terminal, displayRouteLabel: displayedTerminal,
            terminalRouteLabel: terminal, dr: terminal, origin, dest: destination,
            placeNames, placeRouteLabel: placeNames.join("-"), mapSegments, combinedFare,
            userOrigin: origin, userDest: destination, via: null, areaRoute: true,
            cost: gradeChoiceSegments.some(seg => seg.requiresOffer) ? null : oneWayFare, gen: oneWayFare, pre: null, partialRoute: false,
            needsManualFare: oneWayFare === null,
            manualFareLabel: oneWayFare === null ? (areaSegments.some(seg => seg.referenceFare !== null) ? "참고 운임" : "실비 입력") : null,
            gradeSelectable: !!gradeSegmentOverride, gradeSegmentOverride, runtimeFareOverride: null,
            fareAuthority: "connected_7.json", fareExcludesFerry: true, areaSegments,
            sources: [...new Set(areaSegments.map(segment => segment.source))],
            fare_components: { main, transfer: [], access: [], port_access: [] },
            ybezAccessPlan: null, ybezAccessPlans: [], islandLegs: [],
            connectedChoice: "PRIMARY", connectedAlternates: alternates,
            __ybezConnectedDirect: { key: recordKey, reverse, missingMapNodes, directFirst: ordered.some(({original}) => original.direct_first), ...(parts ? {
                composition: parts.map(part => ({ key: part.key, reverse: part.reverse }))
            } : {}) },
            __connectedRuntime: {
                version: "connected-direct-index-1", scopeId: 7, origin, destination,
                routeKey: choice.route_key, nodePath: path, currentFare: oneWayFare, gradePreference: grade,
                choice: "PRIMARY", alternateCount: alternates.length
            }
        };
        if (originalArgs) primaryInputs.set(result, originalArgs);
        return result;
    }

    function islandResult(db, route, origin, destination, recordKey, grade) {
        const [from, to] = route.endpoints;
        const ids = [from.facility_ids[0], to.facility_ids[0]];
        const labels = [from.port_display || from.search_name, to.port_display || to.search_name];
        const amount = isMoney(route.fare) ? route.fare : null;
        const result = materialize(db, {
            route_key: route.route_id, node_path: ids, final_path: labels, fare_snapshot: amount,
            semantic_legs: [{
                leg_id: route.route_id, from_node_id: ids[0], to_node_id: ids[1],
                from_label: labels[0], to_label: labels[1], edge_type: "FERRY", settle_bucket: "OTHER_TRANSPORT",
                fare_rule: "USER_INPUT", amount, source: "island_to_island_routes.json", autosum_allowed: false
            }]
        }, origin, destination, false, recordKey, grade, []);
        return { ...result, fareAuthority: "island_to_island_routes.json" };
    }

    function storedPart(db, from, to, allowReverse) {
        const forward = key(from, to);
        const exact = db.componentRoutes[forward];
        if (exact) return exact.status === "APPROVED" && exact.primary
            ? { key: forward, choice: exact.primary, reverse: false, alternates: exact.alternates }
            : null;

        const backward = key(to, from);
        const opposite = db.componentRoutes[backward];
        return allowReverse && opposite?.status === "APPROVED" && reverseIsSupported(opposite.primary, true)
            ? { key: backward, choice: opposite.primary, reverse: true, alternates: opposite.alternates }
            : null;
    }

    function checkContinuity(db, parts) {
        const issues = [];
        const legs = parts.flatMap(part => part.reverse
            ? [...part.choice.semantic_legs].reverse().map(reverseLeg)
            : part.choice.semantic_legs);
        for (let i = 1; i < legs.length; i++) {
            const left = legs[i - 1];
            const right = legs[i];
            const to = left.to_node_id || left.policy_distance_target_node;
            const from = right.from_node_id || right.policy_distance_target_node;
            if (to && to === from) continue;
            if (left.to_search_id && left.to_search_id === right.from_search_id) continue;
            const toCounty = county(db, to);
            const fromCounty = county(db, from);
            if (toCounty && toCounty === fromCounty) continue;
            issues.push({ to, from, toLabel: left.to_label, fromLabel: right.from_label,
                toCounty, fromCounty, before: left.leg_id, after: right.leg_id });
        }
        return issues;
    }

    function joinPaths(parts, field) {
        const result = [];
        for (const { choice, reverse } of parts) {
            const saved = choice[field] || [];
            const path = reverse ? [...saved].reverse() : saved;
            result.push(...path.slice(result.length && result.at(-1) === path[0] ? 1 : 0));
        }
        return result;
    }

    // Joining two saved island spokes at the same port needs no trip back to the mainland terminal.
    function sharedPortTransfer(parts) {
        if (parts.length !== 2 || !parts[0].reverse || parts[1].reverse) return parts;
        const [a, b] = parts.map(part => part.choice);
        const eligible = (choice, i) => {
            const leg = choice.semantic_legs[i];
            return leg && ["RURAL", "UNCLASSIFIED_ACCESS", "FERRY"].includes(leg.edge_type)
                && leg.autosum_allowed === false && leg.fare_rule === "USER_INPUT"
                && leg.from_node_id && leg.to_node_id && choice.node_path[i] === leg.from_node_id
                && choice.node_path[i + 1] === leg.to_node_id && choice.node_path.length === choice.final_path.length;
        };
        let common = 0;
        while (eligible(a, common) && eligible(b, common)) {
            const left = a.semantic_legs[common], right = b.semantic_legs[common];
            if (left.edge_type !== right.edge_type || left.from_node_id !== right.from_node_id
                || left.to_node_id !== right.to_node_id) break;
            common++;
        }
        if (!common || [a, b].every(choice => choice.semantic_legs.length === common)) return parts;
        return parts.map(part => ({ ...part, choice: { ...part.choice,
            node_path: part.choice.node_path.slice(common), final_path: part.choice.final_path.slice(common),
            semantic_legs: part.choice.semantic_legs.slice(common)
        } }));
    }

    function materializeComposition(db, parts, origin, destination, recordKey, grade, alternates = []) {
        parts = sharedPortTransfer(parts);
        const choice = {
            route_key: recordKey + "|" + parts.map(p => (p.reverse ? "-" : "+") + p.choice.route_key).join("|"),
            node_path: joinPaths(parts, "node_path"),
            final_path: joinPaths(parts, "final_path")
        };
        const result = materialize(db, choice, origin, destination, false, recordKey, grade, alternates, parts);
        if (recordKey.split("__").every(id => db.master.search_entities[id]?.geo_macro === "전남광주")) {
            const legs = result.areaSegments;
            const trunks = [];
            let start = 0;
            // Identify the bus legs inside a composition even when a stored part also contains port access.
            for (let i = 0; i <= legs.length; i++) {
                const leg = legs[i];
                if (leg?.edge_type === "BUS") {
                    const from = leg.connected_from_node_id, to = leg.connected_to_node_id;
                    if (db.localTrunkLinks.has(key(from, to)) || db.localTrunkLinks.has(key(to, from))) continue;
                }
                if (i - start > 1) {
                    const route = legs[start].terminalFrom + " → " + legs[i - 1].terminalTo;
                    trunks.push({ start, end: i, route });
                }
                start = i + 1;
            }
            if (trunks.length) result.localTrunkDisplays = trunks;
        }
        return result;
    }

    // These four island combinations follow the identical approved mainland lookup.
    const approvedTrunks = new Set(["R059__R096", "R059__R088", "R071__R088", "R050__R088"]);
    function composeIslandRoute(db, from, to, origin, destination, grade) {
        const recordKey = key(from, to);
        const unsupported = (reason, issues) => ({ status: "unsupported", key: recordKey, reason, issues });
        if (!from || !to) return unsupported("unknown_endpoint");
        if (from === to) return unsupported("same_endpoint");

        const fromParent = db.islandParents.get(from);
        const toParent = db.islandParents.get(to);
        const start = fromParent || from;
        const end = toParent || to;
        const prefix = fromParent ? storedPart(db, fromParent, from, false) : null;
        const suffix = toParent ? storedPart(db, toParent, to, false) : null;
        let trunk = start === end ? null : storedPart(db, start, end, true);
        if (trunk && fromParent && toParent && approvedTrunks.has([start, end].sort().join("__"))) {
            const choice = regionalChoices(db, start, end)?.gen;
            if (choice) trunk = { ...trunk, choice, key: key(start, end), reverse: false };
        }
        if ((fromParent && !prefix) || (toParent && !suffix)) return unsupported("missing_island_key");
        if (prefix && !reverseIsSupported(prefix.choice, true)) return unsupported("island_reverse_unsupported");
        if (start !== end && !trunk) return unsupported("missing_parent_key");

        const left = prefix ? { ...prefix, reverse: true } : null;
        const parts = [left, trunk, suffix].filter(Boolean);
        const issues = checkContinuity(db, parts);
        if (issues.length) return unsupported("facility_discontinuity", issues);

        const alternates = [];
        const openAlternates = [];
        const rejectedAlternates = [];
        // Keep the saved island connections while checking each saved main-route alternative.
        for (const choice of trunk?.alternates || []) {
            const candidate = { key: trunk.key, routeKey: choice.route_key };
            if (trunk.reverse && !reverseIsSupported(choice, true)) {
                rejectedAlternates.push({ ...candidate, reason: "alternate_reverse_unsupported" });
                continue;
            }
            const alternateParts = [left, { ...trunk, choice }, suffix].filter(Boolean);
            const gaps = checkContinuity(db, alternateParts);
            if (gaps.length) {
                rejectedAlternates.push({ ...candidate, reason: "alternate_facility_discontinuity", issues: gaps });
                continue;
            }
            const alt = materializeComposition(db, alternateParts, origin, destination, recordKey, grade);
            alt.connectedChoice = "ALT";
            alt.__connectedRuntime.choice = "ALT";
            openAlternates.push(alt);
            alternates.push({ choice: "ALT", routeKey: alt.__connectedRuntime.routeKey,
                nodePath: alt.__connectedRuntime.nodePath, routeLabel: alt.routeLabel,
                terminalRouteLabel: alt.terminalRouteLabel, fare: alt.cost,
                gradeProfile: choice.grade_snapshot, areaSegments: alt.areaSegments, sources: alt.sources,
                ...(alt.localTrunkDisplays ? { localTrunkDisplays: alt.localTrunkDisplays } : {}) });
        }
        const result = materializeComposition(db, parts, origin, destination, recordKey, grade, alternates);
        result.__ybezConnectedDirect.rejectedAlternates = rejectedAlternates;
        if (openAlternates.length) return { status: "connected", key: recordKey, result, savedAlternates: openAlternates };
        return { status: "connected", key: recordKey, result };
    }

    const localSourceOrder = ["KOB", "BSTG", "TMN"];
    const localSourceAliases = { KOBUS: "KOB", "코버스": "KOB", BUSTAGO: "BSTG", "버스타고": "BSTG",
        TMONEY: "TMN", "티머니": "TMN" };


    function localSources(rawSources) {
        const unique = [...new Set(rawSources.map(source => localSourceAliases[source.toUpperCase()] ?? source))];
        return [...localSourceOrder.filter(source => unique.includes(source)),
            ...unique.filter(source => !localSourceOrder.includes(source))];
    }

    function busGrade(label) {
        return busGradePairs.some(([general]) => label === general) ? "general"
            : busGradePairs.some(([, deluxe]) => label === deluxe) ? "deluxe" : null;
    }

    function isSingleBusChoice(choice) {
        return choice.semantic_legs?.length === 1 && choice.semantic_legs[0].edge_type === "BUS";
    }

    function localBusParts(view) {
        const gradeChoices = new Map((view.gradeSegmentOverride?.gradeChoiceSegments || [])
            .map(grade => [grade.segmentIndex, grade]));
        return view.areaSegments.flatMap((segment, index) => {
            if (!segment.fare_counted) return [];
            const pair = gradeChoices.get(index);
            const label = segment.fareClass;
            const grade = busGrade(label);
            const sources = segment.displaySources;
            return [{ fare: segment.fare, label, sources,
                general: pair?.gen ?? (grade === "general" ? segment.fare : null),
                deluxe: pair?.pre ?? (grade === "deluxe" ? segment.fare : null),
                generalSources: pair?.genProviders.length ? pair.genProviders : sources,
                deluxeSources: pair?.preProviders.length ? pair.preProviders : sources }];
        });
    }

    function localBusDisplay(db, from, to, record, primary, reverse) {
        // Use the selected facility chain for the title, terminal rows and map.
        if (record.primary?.path_authority === "HUNTER_DIRECT_FIRST") return null;
        if (!db.localBusSearchIds.has(from) || !db.localBusSearchIds.has(to)) return null;
        const representativeFrom = db.localBusRepresentatives.get(from);
        const representativeTo = db.localBusRepresentatives.get(to);
        const matchesRepresentatives = (facilityFrom, facilityTo) => Boolean(representativeFrom && representativeTo
            && facilityFrom === representativeFrom && facilityTo === representativeTo);
        const isRepresentativeDirect = choice => {
            if (!isSingleBusChoice(choice)) return false;
            const { from_node_id: start, to_node_id: end } = choice.semantic_legs[0];
            return reverse ? matchesRepresentatives(end, start) : matchesRepresentatives(start, end);
        };
        const direct = isRepresentativeDirect(record.primary);
        if (!direct && isSingleBusChoice(record.primary)) return null;
        const segments = primary.areaSegments;
        const parts = localBusParts(primary);
        const hasGeneral = parts.every(part => isMoney(part.general));
        const hasDeluxe = (direct || hasGeneral) && parts.some(part => isMoney(part.deluxe));
        const general = hasGeneral ? parts.reduce((sum, part) => sum + part.general, 0) : null;
        const deluxe = hasDeluxe ? parts.reduce((sum, part) => sum + (part.deluxe ?? part.general), 0) : null;
        const generalRaw = hasGeneral ? parts.flatMap(part => part.generalSources) : [];
        const deluxeRaw = hasDeluxe ? parts.flatMap(part =>
            part.deluxe === null ? part.generalSources : part.deluxeSources) : [];
        const rawSources = hasGeneral && hasDeluxe ? [...generalRaw, ...deluxeRaw] : parts.flatMap(part => part.sources);
        const origin = db.master.search_entities[from].label;
        const destination = db.master.search_entities[to].label;
        const first = segments[0], last = segments.at(-1);
        const mapSegments = [{ edge_type: "BUS", kind: "bus", fromPlace: origin, toPlace: destination,
            fromCoordinate: first.fromCoordinate && { ...first.fromCoordinate, name: origin },
            toCoordinate: last.toCoordinate && { ...last.toCoordinate, name: destination } }];
        return { kind: direct ? "direct" : "combo",
            basis: direct ? "primary" : "combo",
            origin, destination, label: origin + " → " + destination,
            terminalFromId: representativeFrom ?? first.connected_from_node_id,
            terminalToId: representativeTo ?? last.connected_to_node_id,
            terminalFrom: db.facilities.facilities[representativeFrom ?? first.connected_from_node_id]?.name ?? "",
            terminalTo: db.facilities.facilities[representativeTo ?? last.connected_to_node_id]?.name ?? "",
            fare: primary.cost, general, deluxe, fareLabel: direct ? parts[0]?.label : null,
            sources: localSources(rawSources), rawSources,
            generalSources: localSources(generalRaw), deluxeSources: localSources(deluxeRaw),
            routeKey: primary.__connectedRuntime.routeKey, edgeIds: [],
            previousRouteKey: primary.__connectedRuntime.routeKey, previousFare: primary.cost,
            distanceKm: direct ? first.distanceKm : null,
            fixedFare: false, overridesPrimary: false, mapSegments };
    }
    // Display only. Keep each direction's saved default and alternate routes.
    function withOppositeBusOffers(record, opposite) {
        const choice = record.primary;
        const legs = choice.semantic_legs;
        const other = opposite?.primary?.semantic_legs;
        if (legs?.length !== 1 || other?.length !== 1) return record;
        const [leg] = legs;
        const [back] = other;
        if (leg.edge_type !== "BUS" || back.edge_type !== "BUS"
            || leg.from_node_id !== back.to_node_id || leg.to_node_id !== back.from_node_id) return record;
        const offers = [...(leg.fare_options || [])];
        const evidence = new Set(offers.flatMap(o => o.source_evidence_ids || []));
        for (const offer of back.fare_options || []) {
            if (!offer.source_evidence_ids?.some(id => !evidence.has(id))) continue;
            offers.push({ ...offer, reverseReference: true });
            for (const id of offer.source_evidence_ids) evidence.add(id);
        }
        return { ...record, primary: { ...choice, semantic_legs: [{ ...leg, fare_options: offers }] } };
    }

    function savedAlternate(db, choice, origin, destination, recordKey, grade) {
        const view = materialize(db, choice, origin, destination, false, recordKey, grade, []);
        view.connectedChoice = "ALT";
        view.__connectedRuntime.choice = "ALT";
        return view;
    }

    function reversePrimary(view, previous, origin, destination) {
        const reverseLabel = value => value?.split(" → ").reverse().join(" → ");
        const reverseSegment = leg => ({
            ...reverseDisplaySegment(leg), fromPlace: leg.toPlace, toPlace: leg.fromPlace,
            referenceReverse: !leg.referenceReverse,
            ...(leg.displayRoute ? { displayRoute: reverseLabel(leg.displayRoute) } : {})
        });
        const reverseSegments = legs => legs.slice().reverse().map(reverseSegment);
        const areaSegments = reverseSegments(view.areaSegments);
        const length = areaSegments.length;
        const places = view.placeNames.slice().reverse();
        const result = {
            ...view, origin, dest: destination, userOrigin: origin, userDest: destination,
            routeLabel: reverseLabel(view.routeLabel), mainRouteLabel: reverseLabel(view.mainRouteLabel),
            terminalRouteLabel: reverseLabel(view.terminalRouteLabel), displayRouteLabel: reverseLabel(view.displayRouteLabel),
            dr: reverseLabel(view.dr), placeNames: places, placeRouteLabel: places.join("-"),
            areaSegments, mapSegments: reverseSegments(view.mapSegments),
            fare_components: { ...view.fare_components, main: reverseSegments(view.fare_components.main) },
            connectedAlternates: previous.connectedAlternates,
            __connectedRuntime: { ...view.__connectedRuntime, origin, destination,
                nodePath: view.__connectedRuntime.nodePath.slice().reverse(),
                routeKey: view.__connectedRuntime.routeKey + "|reverse",
                alternateCount: previous.connectedAlternates.length },
            __ybezConnectedDirect: { ...view.__ybezConnectedDirect, reverse: !view.__ybezConnectedDirect.reverse }
        };
        if (view.__ybezConnectedDirect.composition) {
            result.__ybezConnectedDirect.composition = view.__ybezConnectedDirect.composition.slice().reverse()
                .map(part => ({ ...part, reverse: !part.reverse }));
        }
        if (view.gradeSegmentOverride) {
            const original = view.gradeSegmentOverride;
            const grades = original.gradeChoiceSegments.slice().reverse().map(grade => ({
                ...grade, segmentIndex: length - 1 - grade.segmentIndex, from: grade.to, to: grade.from
            }));
            const first = grades[0];
            result.gradeSegmentOverride = { ...original, ...first, gen: original.gen, pre: original.pre,
                segmentGen: first.gen, segmentPre: first.pre, areaPairKey: key(origin, destination),
                gradeChoiceSegments: grades };
        }
        if (view.gradeChoiceRoute) result.gradeChoiceRoute = reverseLabel(view.gradeChoiceRoute);
        if (view.localTrunkDisplays) {
            result.localTrunkDisplays = view.localTrunkDisplays.slice().reverse().map(trunk => ({
                start: length - trunk.end, end: length - trunk.start, route: reverseLabel(trunk.route)
            }));
        }
        if (view.localBusDisplay) {
            const local = view.localBusDisplay;
            result.localBusDisplay = { ...local, origin, destination, label: reverseLabel(local.label),
                terminalFrom: local.terminalTo, terminalTo: local.terminalFrom,
                terminalFromId: local.terminalToId, terminalToId: local.terminalFromId,
                routeKey: result.__connectedRuntime.routeKey, mapSegments: reverseSegments(local.mapSegments) };
        }
        return result;
    }

    // Use the resolved Mokpo route in the requested direction, including its chosen fares and alternatives.
    function withOfficeAccess(view, access, leaving, input, routeId) {
        const spoke = access.areaSegments[0];
        const port = leaving ? spoke.terminalFrom : spoke.terminalTo;
        const portId = leaving ? spoke.connected_from_node_id : spoke.connected_to_node_id;
        const atOffice = label => facilityName(label) === facilityName(port);
        const endLeg = leaving ? view.areaSegments[0] : view.areaSegments.at(-1);
        const endpoint = leaving ? endLeg?.terminalFrom : endLeg?.terminalTo;
        const addAccess = !atOffice(endpoint);
        const withEnd = (items, extra) => leaving ? [extra, ...items] : [...items, extra];
        const joinLegs = (items, extra) => addAccess ? withEnd(items, extra) : items.slice();
        const title = value => {
            const names = String(value || "").split(/\s*→\s*/).filter(Boolean);
            return atOffice(leaving ? names[0] : names.at(-1)) ? value : withEnd(names, port).join(" → ");
        };
        const areaSegments = joinLegs(view.areaSegments, spoke);
        const mapSegments = joinLegs(view.mapSegments, access.mapSegments[0]);
        const placeNames = areaSegments.length ? [areaSegments[0].fromPlace, ...areaSegments.map(s => s.toPlace)]
            .filter((value, i, values) => value && value !== values[i-1]) : view.placeNames;
        const { origin, destination } = input;
        const old = view.__connectedRuntime;
        const nodePath = [...old.nodePath];
        const nodes = addAccess ? withEnd(nodePath, portId) : nodePath;
        const routeKey = routeId + "|" + old.routeKey;
        const offset = leaving ? Number(addAccess) : 0;
        const result = { ...view, origin, dest:destination, userOrigin:origin, userDest:destination,
            routeLabel:title(view.routeLabel), terminalRouteLabel:title(view.terminalRouteLabel),
            displayRouteLabel:title(view.displayRouteLabel), mainRouteLabel:title(view.mainRouteLabel), dr:title(view.dr),
            areaSegments, mapSegments, placeNames, placeRouteLabel:placeNames.join("-"),
            __ybezConnectedDirect:{...view.__ybezConnectedDirect,key:routeId,parentAccess:true},
            __connectedRuntime:{ ...old, origin, destination, routeKey, nodePath:nodes } };
        if (view.gradeSegmentOverride) {
            const pair = view.gradeSegmentOverride;
            result.gradeSegmentOverride = { ...pair, areaPairKey:routeId, segmentIndex:pair.segmentIndex + offset,
                gradeChoiceSegments:pair.gradeChoiceSegments.map(s => ({...s,segmentIndex:s.segmentIndex + offset})) };
        }
        if (view.localTrunkDisplays) result.localTrunkDisplays = view.localTrunkDisplays.map(trunk =>
            ({...trunk,start:trunk.start + offset,end:trunk.end + offset}));
        if (view.localBusDisplay) result.localBusDisplay = { ...view.localBusDisplay, origin, destination,
            label:title(view.localBusDisplay.label), routeKey, mapSegments:joinLegs(view.localBusDisplay.mapSegments,access.mapSegments[0]) };
        return result;
    }

    function regionalChoices(db, from, to) {
        const table = db.regionalFares;
        const forward = table?.pairs[key(from, to)];
        const entry = forward || table?.pairs[key(to, from)];
        if (!entry) return null;
        const choices = {};
        for (const [grade, references] of Object.entries(entry)) {
            // Regional transfers use ordinary tickets. A verified single-leg direct can keep its premium fare.
            if (grade === "pre" && (!Array.isArray(references) || references.length !== 1)) continue;
            let legs;
            if (references === "storedGeneral") {
                const sourceKey = forward ? key(from, to) : key(to, from);
                legs = db.componentRoutes[sourceKey]?.primary?.semantic_legs;
                if (!legs?.length || !legs.every(leg => leg.edge_type === "BUS" && busGrade(leg.fare_class) === "general")) return null;
            } else if (references === "muanPrimary") {
                const choice = muanPrimary(db);
                if (!choice) return null;
                legs = choice.semantic_legs;
            } else {
                legs = references.map(ref => {
                    const observed = table.observations[ref.replace(/^-/, "")];
                    const backward = ref.startsWith("-");
                    const leg = backward ? reverseLeg(observed) : { ...observed };
                    leg.referenceReverse = backward;
                    return leg;
                });
            }
            if (!forward) legs = legs.slice().reverse().map(leg => ({
                ...reverseLeg(leg), referenceReverse: !leg.referenceReverse
            }));
            const nodes = [], labels = [];
            for (const leg of legs) {
                if (nodes.at(-1) !== leg.from_node_id) {
                    nodes.push(leg.from_node_id);
                    labels.push(leg.from_label);
                }
                nodes.push(leg.to_node_id);
                labels.push(leg.to_label);
            }
            choices[grade] = { route_key: key(from, to) + "__" + grade, node_path: nodes,
                final_path: labels, semantic_legs: legs, direct: legs.length === 1 };
        }
        return choices;
    }

    // Reverse the already resolved journey, including office/port access, manual fares and ALT.
    // Keep the existing service boundary for unsaved Geumdang pairs.
    // Island pairs and separately handled endpoints keep their own resolver.
    const geumdangRoadPeers = new Set(["R033", "R034", "R035", "R036", "R037", "R038", "R039", "R040", "R060", "R062"]);
    function canComposeGeumdang(db, from, to) {
        const peer = from === "R069" ? to : to === "R069" ? from : null;
        if (!peer || !db.islandParents.has("R069")) return false;
        if (db.islandParents.has(peer)) {
            if ((peer === "R033" || peer === "R035") && from === peer) return false;
            return geumdangRoadPeers.has(peer);
        }
        const region = db.master.search_entities[peer];
        // Goseong (Gyeongnam) and Paju already use independent access handling.
        return peer !== "R247" && peer !== "R124" && region?.geo_macro !== "전남광주"
            && (region?.entity_type === "LV4" || region?.entity_type === "LV5");
    }

    // Existing saved choices take priority over a generated reverse island composition.
    async function resolve(input) {
        const decision = await resolveForward(input);
        if (decision.result && !decision.result.__ybezConnectedDirect?.composition) return decision;
        if (!decision.result && !["outside", "unsupported"].includes(decision.status)) return decision;
        const db = await load();
        const from = db.names.get(input.origin) || db.names.get(input.canonicalOrigin);
        const to = db.names.get(input.destination) || db.names.get(input.canonicalDestination);
        if (!from || !to || from === to ||
            ![from, to].some(id => db.master.search_entities[id]?.geo_macro === "전남광주")) return decision;
        if (decision.result) {
            // R032 (신안/신안교육청) extends 목포 with the office access leg.
            const parent = to === "R032" ? db.master.search_entities[to].parent_role_id : to;
            const saved = db.connected.routes[key(parent, from)];
            if (saved?.status !== "APPROVED" || !saved.primary) return decision;
            // Avoid resolving the same route twice, including a paired route sourced from this direction.
            if (db.pairedPrimary?.[key(parent, from)] === key(from, parent)) return decision;
            const legs = saved.primary.semantic_legs;
            const segments = decision.result.areaSegments;
            if (legs?.length === segments.length && segments.every((segment, i) => {
                const leg = legs[legs.length - 1 - i];
                return segment.connected_from_node_id === leg.to_node_id
                    && segment.connected_to_node_id === leg.from_node_id
                    && segment.edge_type === leg.edge_type;
            })) return decision;
        }
        const source = await resolveForward({ ...input, origin: input.destination, destination: input.origin,
            canonicalOrigin: input.canonicalDestination, canonicalDestination: input.canonicalOrigin });
        if (!source.result) {
            if (decision.status === "outside" && canComposeGeumdang(db, from, to)) {
                const joined = composeIslandRoute(db, from, to, input.origin, input.destination,
                    input.gradePreference === "gen" ? "gen" : "pre");
                if (joined.result) return joined;
            }
            return decision;
        }
        const id = key(from, to);
        const flip = (view, connectedAlternates = []) => {
            const out = reversePrimary(view, {connectedAlternates}, input.origin, input.destination);
            out.__ybezConnectedDirect.key = id;
            return out;
        };
        if (decision.result) {
            const result = flip(source.result, decision.result.connectedAlternates);
            return { ...decision, result };
        }
        const savedAlternates = (source.savedAlternates || []).map(view => flip(view));
        const links = savedAlternates.map((alt, i) => ({
            ...source.result.connectedAlternates[i], choice: "ALT", routeKey: alt.__connectedRuntime.routeKey,
            nodePath: alt.__connectedRuntime.nodePath, routeLabel: alt.routeLabel,
            terminalRouteLabel: alt.terminalRouteLabel, fare: alt.cost, areaSegments: alt.areaSegments,
            sources: alt.sources, localTrunkDisplays: alt.localTrunkDisplays
        }));
        return {status:source.status, key:id, result:flip(source.result, links),
            ...(savedAlternates.length ? {savedAlternates} : {})};
    }

    async function resolveForward(input) {
        const decision = await resolveBaseline(input);
        if (!input.desktopRegionalFare || !decision.result) return decision;
        const db = await load();
        const from = db.names.get(input.origin) || db.names.get(input.canonicalOrigin);
        const to = db.names.get(input.destination) || db.names.get(input.canonicalDestination);
        const choices = regionalChoices(db, from, to);
        if (!choices) return decision;
        const views = {};
        const total = choice => choice?.semantic_legs.reduce((sum, leg) => sum + leg.amount, 0) ?? null;
        const general = total(choices.gen), premium = total(choices.pre);
        for (const [grade, choice] of Object.entries(choices)) {
            const view = materialize(db, choice, input.origin, input.destination, false, key(from, to),
                grade, decision.result.connectedAlternates || [], null, []);
            const first = view.areaSegments[0], last = view.areaSegments.at(-1);
            const display = localBusDisplay(db, from, to, {primary:choice}, view, false);
            const fromName = first.terminalFrom, toName = last.terminalTo;
            const originPoint = coordinates(db, db.localBusRepresentatives.get(from), "BUS", input.origin) || first.fromCoordinate;
            const endPoint = coordinates(db, db.localBusRepresentatives.get(to), "BUS", input.destination) || last.toCoordinate;
            const mapSegments = [{ edge_type:"BUS", kind:"bus", fromPlace:input.origin, toPlace:input.destination,
                fromCoordinate:originPoint, toCoordinate:endPoint }];
            view.localBusDisplay = { ...display, kind:choice.direct ? "direct" : "combo", origin:input.origin,
                destination:input.destination, label:input.origin + " → " + input.destination,
                terminalFrom:fromName, terminalTo:toName, terminalFromId:first.from_node_id, terminalToId:last.to_node_id,
                mapSegments, fare:view.cost, general, deluxe:premium, fareLabel:choice.direct ? first.fareClass : null,
                sources:localSources(view.areaSegments.flatMap(l => l.displaySources)), overridesPrimary:true };
            view.general = general;
            view.premium = premium;
            view.gradeChoiceRoute = view.localBusDisplay.label;
            view.fareAuthority = "fare_candidates.json";
            views[grade] = view;
        }
        const selected = input.gradePreference === "gen" ? views.gen : views.pre;
        return { ...decision, result:selected || views.gen || views.pre, regionalViews:views };
    }


    async function resolveBaseline(input) {
        const db = await load();
        const from = db.names.get(input.origin) || db.names.get(input.canonicalOrigin);
        const to = db.names.get(input.destination) || db.names.get(input.canonicalDestination);
        const officeId = "R032";
        if (from !== to && (from === officeId || to === officeId)) {
            const endpoints = db.connected.routes[key(from, to)]?.endpoints;
            if (endpoints && endpoints[0]?.search_id === from && endpoints[1]?.search_id === to)
                return resolvedPrimary(input);
            const leaving = from === officeId;
            const parent = db.master.search_entities[officeId].parent_role_id;
            const other = leaving ? to : from;
            const spoke = storedPart(db, parent, officeId, false);
            const parentName = db.master.search_entities[parent].label;
            if (spoke && other) {
                const routeId = key(from, to);
                const access = materialize(db, spoke.choice, input.origin, input.destination, leaving,
                    spoke.key, input.gradePreference, []);
                if (other === parent) return {status:"connected", key:routeId, result:access};
                const parentInput = leaving ? { ...input, origin:parentName, canonicalOrigin:parentName }
                    : { ...input, destination:parentName, canonicalDestination:parentName };
                const trunk = await resolveBaseline(parentInput);
                if (trunk.result) {
                    const extend = view => withOfficeAccess(view, access, leaving, input, routeId);
                    const result = extend(trunk.result);
                    const savedAlternates = (trunk.savedAlternates || []).map(extend);
                    result.connectedAlternates = result.connectedAlternates.map((item, i) => {
                        const alt = savedAlternates[i];
                        return alt ? { ...item, routeKey:alt.__connectedRuntime.routeKey, nodePath:alt.__connectedRuntime.nodePath,
                            routeLabel:alt.routeLabel, terminalRouteLabel:alt.terminalRouteLabel, areaSegments:alt.areaSegments } : item;
                    });
                    return { ...trunk, key:routeId, result, savedAlternates };
                }
            }
        }
        const useMuanTransfer = input.desktopRegionalFare && from === "R075" && to === "R023";
        const decision = await resolvedPrimary(useMuanTransfer ? { ...input, useMuanTransfer } : input);
        if (useMuanTransfer) return decision;
        if (db.pairedPrimary?.[key(from, to)] !== key(to, from) || !decision.result) return decision;
        const source = await resolvedPrimary({ ...input,
            origin: input.destination, destination: input.origin,
            canonicalOrigin: input.canonicalDestination, canonicalDestination: input.canonicalOrigin });
        if (!source.result) return decision;
        return { ...decision, result: reversePrimary(source.result, decision.result, input.origin, input.destination) };
    }

    async function resolvedPrimary(input) {
        const decision = await resolveStored(input);
        const args = primaryInputs.get(decision.result);
        if (!args) return decision;
        const [db, choice, origin, destination, reverse, recordKey, grade, alternates, parts, patches] = args;
        const result = materialize(db, choice, origin, destination, reverse, recordKey, grade, alternates, parts, patches);
        if (decision.result.gradeChoiceRoute) result.gradeChoiceRoute = decision.result.gradeChoiceRoute;
        const changedPath = patches.some(p => p.shortcut);
        if (!changedPath && decision.result.localTrunkDisplays) result.localTrunkDisplays = decision.result.localTrunkDisplays;
        if (decision.result.localBusDisplay && !changedPath) {
            const from = db.names.get(origin), to = db.names.get(destination);
            const display = localBusDisplay(db, from, to, { primary: choice }, result, reverse);
            if (display) result.localBusDisplay = display;
        }
        return { ...decision, result };
    }

    // Index-only override until the next Route_Sim fare import. Keep the collector stop distinct from 남악 (8133).
    const yeongamJunctionLeg = {
        leg_id: "bustago_7b94f1b004774d44e1fd4051c9b8",
        from_node_id: "NODE_0191", to_node_id: "BUSTAGO:8314",
        from_label: "영암여객자동차터미널(영암)", to_label: "도청입",
        edge_type: "BUS", transport_mode: "BUS", settle_bucket: "MAIN_FARE",
        fare_rule: "FIXED", amount_role: "OBSERVED_BUS_FARE", autosum_allowed: true,
        amount: 4500, fare_class: "시외일반", canonical_grade: "intercity_normal",
        source: "버스타고", route_ref: "808047802401",
        fare_provenance: {
            providers: ["bustago"], from_code: "8047", to_code: "8314",
            from_name: "영암", to_name: "도청입", service_date: "2026-10-04",
            source_evidence_ids: ["bustago_7b94f1b004774d44e1fd4051c9b8"]
        }
    };

    // Namak has separate drop-off and boarding facilities for this transfer.
    function muanPrimary(db) {
        function busLeg(fromCode, toCode, fromLabel, toLabel, fallback) {
            const rows = db.bustagoGeneral.get(key(fromCode, toCode)) || [];
            if (!rows.length) return fallback;
            const newest = rows.reduce((date, edge) => edge.collected_at > date ? edge.collected_at : date, "");
            const current = rows.filter(edge => (edge.collected_at || "") === newest);
            const edge = current[0];
            if (!edge || !current.every(row => row.fare === edge.fare)) return null;
            return {
                leg_id: edge.edge_id, edge_type: "BUS", transport_mode: "INTERCITY_BUS",
                from_node_id: edge.from_facility_id, to_node_id: edge.to_facility_id,
                from_label: fromLabel, to_label: toLabel, fare_rule: "FIXED",
                settle_bucket: "MAIN_FARE", amount_role: "OBSERVED_BUS_FARE", amount_basis: "ONEWAY",
                autosum_allowed: true, amount: edge.fare, fare_class: edge.grade,
                canonical_grade: "intercity_normal", route_ref: edge.edge_id, source: "버스타고",
                fare_provenance: { providers: ["bustago"], from_code: fromCode, to_code: toCode,
                    source_evidence_ids: edge.evidence_id ? [edge.evidence_id] : [] }
            };
        }
        const savedArrival = junctionPrimary(db, "R075", "R027").semantic_legs[0];
        const savedCodes = savedArrival.fare_provenance || {};
        const pinnedArrival = (savedCodes.from_code === "8047" && savedCodes.to_code === "8314")
            || (savedArrival.from_node_id === yeongamJunctionLeg.from_node_id
                && savedArrival.to_node_id === yeongamJunctionLeg.to_node_id
                && savedCodes.providers?.includes("bustago"));
        const savedLeg = pinnedArrival && savedArrival.fare_class === "시외일반" ? savedArrival : yeongamJunctionLeg;
        const first = busLeg("8047", "8314", "영암여객자동차터미널(영암)", "도청입구사거리",
            { ...savedLeg, to_label: "도청입구사거리", direct_first: false });
        const last = busLeg("8133", "8025", "남악정류소(무안)", "무안버스터미널(무안)", null);
        if (!first || !last) return null;
        return { route_key: "R075__R023__BUSTAGO_8047_8314__8133_8025", direct: false,
            node_path: [first.from_node_id, first.to_node_id, last.from_node_id, last.to_node_id],
            final_path: [first.from_label, first.to_label, last.from_label, last.to_label],
            semantic_legs: [first, last] };
    }

    function junctionPrimary(db, from, to) {
        const outbound = from === "R075" && to === "R027";
        if (!outbound && !(from === "R027" && to === "R075")) return null;
        const side = outbound ? "to" : "from";
        function importedChoice(a, b, stopSide) {
            const choice = db.connected.routes[key(a, b)]?.primary;
            const leg = choice?.semantic_legs?.[0];
            if (choice?.semantic_legs?.length !== 1 || leg.edge_type !== "BUS" || !isMoney(leg.amount)) return null;
            const hasStop = facilityName(leg[stopSide + "_label"]) === yeongamJunctionLeg.to_label
                || leg[stopSide + "_node_id"] === yeongamJunctionLeg.to_node_id;
            return hasStop ? choice : null;
        }
        const exact = importedChoice(from, to, side);
        const collected = exact || (outbound ? null : importedChoice(to, from, "to"));
        const sourceLeg = collected?.semantic_legs[0] || yeongamJunctionLeg;
        const reverseReference = !outbound && !exact;
        const leg = { ...(reverseReference ? reverseLeg(sourceLeg) : sourceLeg),
            [side + "_label"]: "도청입구사거리", direct_first: true,
            referenceReverse: reverseReference || sourceLeg.referenceReverse === true };
        return { ...exact, route_key: exact?.route_key || key(from, to) + "__BUSTAGO_8314",
            node_path: [leg.from_node_id, leg.to_node_id], final_path: [leg.from_label, leg.to_label],
            semantic_legs: [leg], direct: true, fare_snapshot: leg.amount, grade_snapshot: leg.fare_class,
            fareAuthority: collected ? "connected_7.json" : "버스타고" };
    }

    async function resolveStored({ origin, destination, canonicalOrigin, canonicalDestination, gradePreference, desktopRegionalFare, useMuanTransfer }) {
        const db = await load();
        const from = db.names.get(origin) || db.names.get(canonicalOrigin);
        const to = db.names.get(destination) || db.names.get(canonicalDestination);
        const fromParent = db.islandParents.get(from);
        const toParent = db.islandParents.get(to);
        const keepExisting = [from, to].some(id => id === "R069"
            || Object.hasOwn(db.islands.search_entities, id)
            || db.master.search_entities[id]?.parent_role_id === "R248");
        const grade = gradePreference === "gen" ? "gen" : "pre";
        const forward = key(from, to);
        const reverseIsland = db.islandPairs.get(key(to, from));
        const savedIslandPair = db.islandPairs.get(forward) || (reverseIsland && {
            ...reverseIsland, endpoints: reverseIsland.endpoints.slice().reverse()
        });
        const savedParentToIsland = from === toParent && toParent && db.connected.routes[forward]?.primary;
        const exact = db.connected.routes[forward];
        const savedRegional = exact && db.master.search_entities[from]?.geo_macro === "전남광주"
            && db.master.search_entities[to]?.geo_macro === "전남광주";
        if (!savedRegional && (fromParent || toParent) && !keepExisting && !savedIslandPair && !savedParentToIsland) {
            const decision = composeIslandRoute(db, from, to, origin, destination, grade);
            if (decision.result && exact?.status === "APPROVED" && exact.alternates?.length)
                decision.savedAlternates = exact.alternates.map(choice => savedAlternate(db, choice, origin, destination, forward, grade));
            return decision;
        }
        if (!from || !to || from === to) return { status: "outside" };
        const backward = key(to, from);
        if (exact && exact.status !== "APPROVED") return { status: "held", key: forward };
        const island = savedIslandPair;
        const opposite = db.connected.routes[backward];
        const reverse = !exact && !island && opposite?.status === "APPROVED" && reverseIsSupported(opposite.primary);
        const decision = db.fareDecisions[forward];
        const record = exact && decision?.useOppositeOffers && opposite?.status === "APPROVED"
            ? withOppositeBusOffers(exact, opposite) : exact || (reverse ? opposite : null);
        if (record?.primary) {
            const recordKey = reverse ? backward : forward;
            const savedAlternates = [];
            const alternates = (record.alternates || []).filter(choice => !reverse || reverseIsSupported(choice)).map(choice => {
                const saved = reverse ? materialize(db, choice, origin, destination, true, recordKey, grade, [])
                    : savedAlternate(db, choice, origin, destination, recordKey, grade);
                if (reverse) {
                    saved.connectedChoice = "ALT";
                    saved.__connectedRuntime.choice = "ALT";
                    savedAlternates.push(saved);
                }
                if (!reverse) savedAlternates.push(saved);
                return { choice: "ALT", routeKey: saved.__connectedRuntime.routeKey,
                    nodePath: saved.__connectedRuntime.nodePath, routeLabel: saved.routeLabel,
                    terminalRouteLabel: saved.terminalRouteLabel, fare: isMoney(choice.fare_snapshot) ? choice.fare_snapshot : null,
                    gradeProfile: choice.grade_snapshot, areaSegments: saved.areaSegments, sources: saved.sources };
            });
            if (useMuanTransfer) {
                const choice = muanPrimary(db);
                if (!choice) return { status: "held", key: forward };
                const result = materialize(db, choice, origin, destination, false, forward, grade, alternates, null, []);
                result.localBusDisplay = localBusDisplay(db, from, to, {primary: choice}, result, false);
                result.fareAuthority = "버스타고";
                return { status: "connected", key: forward, result, ...(savedAlternates.length ? { savedAlternates } : {}) };
            }
            const useOpposite = decision?.useOppositePrimary && opposite?.status === "APPROVED"
                && reverseIsSupported(opposite.primary)
                && opposite.primary.node_path?.[0] === record.primary.node_path?.at(-1)
                && opposite.primary.node_path?.at(-1) === record.primary.node_path?.[0];
            const displayRecord = useOpposite ? opposite : record;
            const junction = desktopRegionalFare && junctionPrimary(db, from, to);
            const displayReverse = !junction && (reverse || Boolean(useOpposite));
            // The old regional direct-fare patches price the Samho leg of the former route.
            const result = materialize(db, junction || displayRecord.primary, origin, destination, displayReverse,
                useOpposite && !junction ? backward : recordKey, grade, alternates, null, junction ? [] : undefined);
            if (junction) {
                result.fareAuthority = junction.fareAuthority;
                // The regional map shows the searched places. Keep its Namak marker separate from the fare stop.
                const mapLeg = result.mapSegments[0];
                const stopPoint = from === "R027" ? "fromCoordinate" : "toCoordinate";
                if (!mapLeg[stopPoint]) {
                    const place = coordinates(db, db.localBusRepresentatives.get("R027"), "BUS", "남악");
                    result.mapSegments = [{ ...mapLeg, [stopPoint]: place }];
                }
            }
            const display = !junction && localBusDisplay(db, from, to, displayRecord, result, displayReverse);
            if (display) result.localBusDisplay = display;
            if (exact?.primary?.grade_display === "journey")
                result.gradeChoiceRoute = [origin, destination].join(" → ");
            return { status: "connected", key: recordKey, result, ...(savedAlternates.length ? { savedAlternates } : {}) };
        }
        if (island) return { status: "island", key: forward, result: islandResult(db, island, origin, destination, forward, grade) };
        if (exact || db.origins.has(from) || db.origins.has(to)) return { status: "unsupported", key: forward };
        return { status: "outside" };
    }

    function storedBusSegment(db, leg, seen) {
        const segment = toSegment(db, leg, leg, false, countedLeg(leg, seen));
        const label = leg.default_option_label || leg.fare_class;
        const savedGrade = busGrade(label);
        const options = (leg.fare_options || []).filter(option => isMoney(option.amount) && option.amount > 0);
        const savedSources = localSources([...segment.displaySources, ...fareProviders(options
            .filter(option => option.label === label && option.amount === segment.fare)
            .flatMap(option => option.providers || []))]);
        const otherGrade = savedGrade === "general" ? "deluxe" : "general";
        const family = busGradePairs.find(pair => pair.includes(label));
        const sameFamilyOptions = options.filter(option => family?.includes(option.label) && busGrade(option.label) === otherGrade);
        const otherOptions = sameFamilyOptions.length ? sameFamilyOptions
            : options.filter(option => busGrade(option.label) === otherGrade);
        const otherAmounts = new Set(otherOptions.map(option => option.amount));
        // The saved leg fixes its own grade. A different grade is selectable only if it has one amount.
        const other = savedGrade && otherAmounts.size === 1 ? otherOptions[0] : null;
        const otherSources = other ? localSources(fareProviders(otherOptions.flatMap(option => option.providers || []))) : [];
        const general = savedGrade === "general" ? segment.fare : other?.amount ?? null;
        const premium = savedGrade === "deluxe" ? segment.fare : other?.amount ?? null;
        const generalLabel = savedGrade === "general" ? label : other?.label;
        const premiumLabel = savedGrade === "deluxe" ? label : other?.label;
        const gradeKey = name => {
            if (!name) return undefined;
            const family = name.startsWith("고속") ? "express" : "intercity";
            return family + (busGrade(name) === "general" ? "_normal" : "_deluxe");
        };
        const generalSources = savedGrade === "general" ? savedSources : otherSources;
        const premiumSources = savedGrade === "deluxe" ? savedSources : otherSources;
        return { ...segment, ...gradeChoice(leg, 0), general, premium,
            gen: general ?? segment.fare, pre: premium ?? segment.fare,
            genLabel: generalLabel, preLabel: premiumLabel, generalLabel, premiumLabel,
            generalGrade: gradeKey(generalLabel), premiumGrade: gradeKey(premiumLabel),
            generalSources, premiumSources, fareOptions: options,
            gradeSelectable: general != null && premium != null,
            displaySources: savedSources, sources: savedSources,
            sourceLabel: savedSources.join("·") };
    }

    function approvedPrimary(db, origin, destination, desktopRegionalFare) {
        const localId = value => db.localBusSearchIds.has(value) ? value : db.names.get(value);
        const from = localId(origin);
        const to = localId(destination);
        if (!db.localBusSearchIds.has(from) || !db.localBusSearchIds.has(to) || from === to) return null;
        const pairKey = key(from, to);
        const record = db.componentRoutes[pairKey];
        const junction = desktopRegionalFare && junctionPrimary(db, from, to);
        const choices = desktopRegionalFare && regionalChoices(db, from, to);
        const choice = choices ? choices.pre || choices.gen : desktopRegionalFare && from === "R075" && to === "R023" ? muanPrimary(db)
            : junction || (record?.status === "APPROVED" ? record.primary : null);
        if (!choice?.semantic_legs?.length || !choice.semantic_legs.every(leg => leg.edge_type === "BUS")) return null;

        const seen = new Set();
        const segments = choice.semantic_legs.map(leg => storedBusSegment(db, leg, seen));
        const placeNames = routePlaces(db, choice.final_path || [], segments, record.origin, record.destination);
        // Expose the registered municipality only for an approved replacement leg.
        for (const [i, leg] of choice.semantic_legs.entries()) {
            if (!leg.direct_first) continue;
            const municipality = id => {
                const node = db.nodes.nodes[db.facilities.facilities[id]?.node_id];
                return node?.municipality?.replace(/[시군]$/, "") || null;
            };
            segments[i].directMunicipalities = [municipality(leg.from_node_id), municipality(leg.to_node_id)];
        }
        const priced = segments.every(segment => segment.fare_counted);
        const fare = priced ? segments.reduce((total, segment) => total + segment.fare, 0) : null;
        const hasGeneral = priced && segments.every(segment => isMoney(segment.general));
        const hasPremium = hasGeneral && segments.some(segment => isMoney(segment.premium));
        const sumChoice = choice => choice?.semantic_legs.reduce((sum, leg) => sum + leg.amount, 0) ?? null;
        const general = choices ? sumChoice(choices.gen) : hasGeneral ? segments.reduce((total, segment) => total + segment.general, 0) : null;
        const premium = choices ? sumChoice(choices.pre) : hasPremium ? segments.reduce((total, segment) => total + (segment.premium ?? segment.general), 0) : null;
        const sources = localSources(segments.flatMap(segment => hasPremium
            ? [...segment.generalSources, ...segment.premiumSources, ...segment.sources]
            : segment.sources));
        return { kind: segments.length === 1 ? "direct" : "combo", fare, general, premium,
            single: premium != null && general != null ? null : fare, segments, sources, sourceLabel: sources.join("·"),
            origin: record.origin, destination: record.destination, placeNames,
            routeKey: choice.route_key, nodePath: [...choice.node_path] };
    }

    async function prepareStoredFares() {
        const db = await load();
        const representativeIds = new Map([...db.localBusRepresentatives].map(([id, facility]) => [facility, id]));
        return {
            getPrimary: (origin, destination, desktopRegionalFare) => approvedPrimary(db, origin, destination, desktopRegionalFare),
            sortSources: localSources,
            localSearchIdForFacility: facility => representativeIds.get(facility) ?? null
        };
    }

    // A stop is an actual visit. Only discard a second copy of the same
    // directed access edge at the seam; an edge back from the stop is a new ride.
    function repeatedAccess(a, b) {
        if (!a || !b || !["LOCAL_LONG", "EXTERNAL_ACCESS", "UNCLASSIFIED_ACCESS"].includes(a.edge_type)
            || a.edge_type !== b.edge_type || !a.connected_from_node_id || !a.connected_to_node_id
            || a.connected_from_node_id !== b.connected_from_node_id
            || a.connected_to_node_id !== b.connected_to_node_id) return false;
        return (a.leg_id && a.leg_id === b.leg_id)
            || a.edge_ids?.some(id => id && b.edge_ids?.includes(id));
    }

    function joinVisit(left, right, input, alternate) {
        const {origin, via, destination, gradePreference} = input;
        const views = [left, right];
        const areaSegments = [], mapSegments = [], gradeChoiceSegments = [];
        const path = [], places = [], labels = [];
        const append = (target, rows) => {
            for (const row of rows) if (row && target.at(-1) !== row) target.push(row);
        };
        let total = 0, priced = false;
        for (const view of views) {
            const legs = view.areaSegments;
            const duplicate = repeatedAccess(areaSegments.at(-1), legs[0]);
            const start = duplicate ? 1 : 0;
            const offset = areaSegments.length - start;
            const skipped = duplicate && legs[0].fare_counted ? Number(legs[0].fare || 0) : 0;
            if (Number.isFinite(view.gen)) { total += view.gen - skipped; priced = true; }
            for (const item of view.gradeSegmentOverride?.gradeChoiceSegments || []) {
                if (item.segmentIndex >= start)
                    gradeChoiceSegments.push({...item, segmentIndex:offset + item.segmentIndex});
            }
            const added = legs.slice(start);
            if (view === right && added.length) added[0] = {...added[0], visitStart:true};
            areaSegments.push(...added);
            const map = view.mapSegments || legs;
            mapSegments.push(...map.slice(duplicate && repeatedAccess(areaSegments[offset], map[0]) ? 1 : 0));
            append(path, view.__connectedRuntime.nodePath);
            append(places, view.placeNames || [view.origin, view.dest]);
            append(labels, (view.terminalRouteLabel || view.routeLabel).split(/\s*→\s*/));
        }
        const key = JSON.stringify([origin, via, destination, ...views.map(x => x.__connectedRuntime.routeKey)]);
        const cost = priced ? total : null;
        const sumGrade = grade => total + gradeChoiceSegments.reduce((sum, item) =>
            sum + item[grade] - areaSegments[item.segmentIndex].fare, 0);
        const first = gradeChoiceSegments[0];
        const gradeSegmentOverride = first ? {
            ...first, gen:sumGrade("gen"), pre:sumGrade("pre"), segmentGen:first.gen, segmentPre:first.pre,
            areaPairKey:key, fixedExtra:0, r5WholeRouteGradeTotal:true, gradeChoiceSegments
        } : null;
        const choice = alternate ? "ALT" : "PRIMARY";
        const routeLabel = labels.join(" → ");
        const main = areaSegments.filter(x => x.fare_counted).map(x => ({...x,
            kind:"main", side:"main", included_in_main_fare:true, segment_key:x.leg_id || x.route_ref}));
        return {
            origin, via, dest:destination, userOrigin:origin, userDest:destination, areaRoute:true,
            routeLabel, dr:routeLabel, mainRouteLabel:routeLabel, displayRouteLabel:routeLabel, terminalRouteLabel:routeLabel,
            placeNames:places, placeRouteLabel:places.join("-"), mapSegments, areaSegments, combinedFare:false,
            cost:gradeChoiceSegments.some(x => x.requiresOffer) ? null : cost, gen:cost, pre:null,
            partialRoute:false, needsManualFare:cost === null,
            manualFareLabel:cost === null ? left.manualFareLabel || right.manualFareLabel : null,
            gradeSelectable:!!first, gradeSegmentOverride, runtimeFareOverride:null,
            fareAuthority:[...new Set(views.map(x => x.fareAuthority))].join(" + "), fareExcludesFerry:true,
            sources:[...new Set(views.flatMap(x => x.sources))],
            fare_components:{main, transfer:[], access:[], port_access:[]},
            ybezAccessPlan:null, ybezAccessPlans:[], islandLegs:[], connectedChoice:choice, connectedAlternates:[],
            visitParts:views,
            __ybezConnectedDirect:{key, reverse:false, missingMapNodes:[...new Set(views.flatMap(x =>
                x.__ybezConnectedDirect.missingMapNodes || []))]},
            __connectedRuntime:{version:"connected-direct-index-1", scopeId:7, origin, destination,
                routeKey:key, nodePath:path, currentFare:cost, gradePreference, choice, alternateCount:0}
        };
    }

    async function resolveVisit(input, verifiedOutside) {
        const {origin, via, destination, canonicalOrigin, canonicalVia, canonicalDestination,
            gradePreference, desktopRegionalFare} = input;
        const lookup = (a,b,ca,cb) => resolve({origin:a,destination:b,canonicalOrigin:ca,canonicalDestination:cb,
            gradePreference,desktopRegionalFare});
        const [a,b] = await Promise.all([lookup(origin,via,canonicalOrigin,canonicalVia),
            lookup(via,destination,canonicalVia,canonicalDestination)]);
        const left = a.result || (a.status === "outside" && b.result && verifiedOutside(canonicalOrigin,canonicalVia,"origin"));
        const right = b.result || (b.status === "outside" && a.result && verifiedOutside(canonicalVia,canonicalDestination,"destination"));
        if (!left || !right) return {status:"held"};
        const result = joinVisit(left,right,input,false);
        // Change one half at a time. Preserve the saved order on each side.
        const savedAlternates = [
            ...(a.savedAlternates || []).map(x => joinVisit(x,right,input,true)),
            ...(b.savedAlternates || []).map(x => joinVisit(left,x,input,true))
        ];
        result.__connectedRuntime.alternateCount = savedAlternates.length;
        result.connectedAlternates = savedAlternates.map(x => ({choice:"ALT",routeKey:x.__connectedRuntime.routeKey,
            nodePath:x.__connectedRuntime.nodePath,routeLabel:x.routeLabel,terminalRouteLabel:x.terminalRouteLabel,
            fare:x.cost,areaSegments:x.areaSegments,sources:x.sources}));
        return {status:"connected",key:result.__ybezConnectedDirect.key,result,savedAlternates};
    }


    function manualFareDisplay(kind, route) {
        const type = kind === "rural" ? "RURAL" : ["ferry", "dosun"].includes(kind) ? "FERRY" : "";
        return displayAliases.get(type + "|" + routeTextKey(route)) || null;
    }

    globalThis.YBEZConnectedDirect = Object.freeze({ resolve, manualFareDisplay, resolveVisit, prepareStoredFares,
        getFacilityCatalog:() => facilityCatalog });
})();
