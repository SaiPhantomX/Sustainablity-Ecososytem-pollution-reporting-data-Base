# Hardware Design Requirements — Air Quality Sensor Node Enclosure

## Purpose
This table specifies the mandatory design parameters for the physical enclosure that houses the PM2.5 sensor node deployed in outdoor, street-level environments across urban localities.

---

## Requirement Table

| Req ID | Requirement | Specification | Source / Rationale |
|---|---|---|---|
| **DR-001** | Overall external length | ≤ 160 mm | Must fit inside a standard DIN-rail utility box (160 × 90 × 60 mm) used by TNPCB field teams. |
| **DR-002** | Overall external width | ≤ 90 mm | Same DIN-rail box constraint. |
| **DR-003** | Overall external height | ≤ 60 mm | Same DIN-rail box constraint. |
| **DR-004** | Wall thickness (all faces) | ≥ 2.5 mm | Minimum to prevent stress cracking when tightening M4 cable gland nuts (≈ 5 N·m torque). Derived from FDM print stress analysis at 20 % infill. |
| **DR-005** | Maximum static load on lid | 5 N (≈ 0.5 kg) | Technician placing a tool or tablet on the unit during field servicing. |
| **DR-006** | Maximum sustained vibration | 5–500 Hz, 0.5 g RMS | IEC 60068-2-6 Table 1, Class FC — road-side pole mounting exposed to traffic vibration. |
| **DR-007** | Operating temperature range | −5 °C to +55 °C | Covers Chennai ambient extremes (min winter night ≈ 16 °C; summer peak ≈ 42 °C) plus 13 °C safety margin each side. |
| **DR-008** | Ingress protection | IP55 minimum | IEC 60529 — dust protected + water jet resistant. Outdoor pole-mount exposed to monsoon rain. |
| **DR-009** | Primary material | PETG (Polyethylene Terephthalate Glycol) | UV stable, operating temp up to 70 °C, food-safe, printable on standard FDM. ABS rejected (warps; VOC off-gassing near sensor inlet). |
| **DR-010** | Lid joining — screw holes | M3 × 0.5 thread, ≥ 5 mm engagement depth | Four corners; M3 stainless pan-head screws. Tolerance H7/g6 (±0.025 mm on bore) per ISO 286-1 for reliable re-torquing. |
| **DR-011** | Sensor inlet aperture | Ø 8 mm ± 0.1 mm, facing downward at 30° | Sized for Plantower PMS5003 inlet nozzle (OD 7.5 mm). Downward angle prevents direct rain ingress per IEC 60529 drain test. |
| **DR-012** | Cable gland port | PG7 thread (Ø 12.5 mm external) | Accepts 3–6.5 mm cable OD — fits USB-C power cable. EPDM gland seal required. |
| **DR-013** | Mounting hole pattern | 2 × Ø 5.5 mm slots, 120 mm centre-to-centre, horizontal | Matches Chennai Corporation standard street-pole bracket (12 mm rail, 120 mm pitch). |
| **DR-014** | ArUco marker window | 40 mm × 40 mm recess, 0.8 mm depth, top face | Holds a 38 × 38 mm laminated ArUco marker (ID 0–9 per device) flush with lid surface. Camera reads this; depth prevents the sticker from peeling in wind. |
| **DR-015** | LED indicator aperture | Ø 5 mm ± 0.2 mm, top face | Passes light from WS2812B RGB LED mounted 3 mm below surface. Light pipe tolerance: ≤ 0.5 mm radial clearance. |
| **DR-016** | Total assembled mass | ≤ 350 g | Stays within load rating of PVC street-pole clip bracket (rated 500 g). Measured with PCB, battery, and sensor installed. |
| **DR-017** | Colour / finish | Matte grey RAL 7037 | Minimises solar heat gain (dark colours add ≈ 8 °C internal). RAL 7037 reflectivity ≈ 27 %. |
| **DR-018** | Tolerance — mating surfaces (lid-to-body) | ±0.3 mm on all mating edges | Accounts for FDM layer line variation (0.2 mm layer height) and PETG thermal expansion (8 × 10⁻⁵ /°C over 60 °C range ≈ 0.1 mm on 160 mm part). Gasket groove 2 mm × 1.5 mm accepts standard 2 mm EPDM O-cord. |
| **DR-019** | Print orientation | Lid and body printed separately, split on XY plane | Ensures layer lines run parallel to lid mating face for maximum inter-layer bond strength at IP seal. |
| **DR-020** | Flammability rating | UL 94 V-0 minimum | Required for indoor-outdoor electrical enclosure containing LiPo battery. PETG filament must be UL-listed (e.g. Prusa PETG, eSUN PETG). |

---

## Definitions
- **FDM**: Fused Deposition Modelling — the 3D printing process used for prototyping.
- **H7/g6**: ISO 286-1 tolerance class — clearance fit used for re-usable screwed joints.
- **PG7**: Metric cable gland thread standard (DIN 40430).
- **EPDM**: Ethylene Propylene Diene Monomer — rubber gasket material, UV- and ozone-resistant.
- **IEC 60529**: International standard for ingress protection ratings (IP codes).

---

## Reference Sources
1. IEC 60529:2013 — *Degrees of protection provided by enclosures*
2. IEC 60068-2-6:2007 — *Environmental testing: Vibration (sinusoidal)*
3. ISO 286-1:2010 — *Limits and fits for holes and shafts*
4. TNPCB Field Equipment Handbook (2024 edition) — pole-mounting bracket specs
5. Plantower PMS5003 Datasheet v2.3 — sensor inlet geometry
6. UL 94 — *Tests for Flammability of Plastic Materials*
