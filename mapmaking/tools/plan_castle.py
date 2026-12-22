#!/usr/bin/env python3
"""The floor plan of the castle, in a form that is easy to change.

    python3 tools/plan_castle.py        writes layout/castle.json

Change rooms here, not in castle.json. Doors only need the two rooms and a place
along the wall between them; everything else is worked out. tools/layout.py
checks the result. Metres; x east, y north, z up; the courtyard is south of the
keep, the vampires come from the north.
"""
import planner
from planner import *  # noqa: F401,F403 (the words the plan is written in: tools/planner.py)

# --- outside the walls -------------------------------------------------------

area("south_road", "South road", "outside", 0, 0, (-20, -92, 20, -64))
area("north_field", "North field", "outside", 0, 0, (-25, 61, 25, 96))
area("west_ridge", "West ridge", "outside", 0, 0, (-98, 28, -64, 74))
area("east_village", "Burnt village", "outside", 0, 0, (64, 28, 98, 74))

# The rock all of this stands on. The cliff goes round the castle and the fields;
# between wall and rim there is a ledge to walk on. Nobody gets past the rim.
plateau = {"outline": [
    [-26, -96], [-9, -101], [8, -98], [25, -97], [30, -85], [34, -76], [51, -73], [67, -75], [75, -66], [73, -49],
    [77, -31], [73, -9], [76, 8], [78, 20], [92, 19], [103, 26], [107, 44], [104, 61], [108, 75], [97, 82],
    [81, 79], [66, 77], [49, 72], [36, 75], [31, 85], [34, 97], [18, 104], [2, 101], [-16, 105], [-31, 99],
    [-33, 86], [-38, 73], [-54, 75], [-66, 80], [-84, 82], [-99, 80], [-106, 70], [-103, 52], [-108, 38], [-101, 24],
    [-88, 20], [-76, 19], [-73, 4], [-77, -14], [-72, -32], [-76, -50], [-73, -66], [-65, -75], [-49, -72], [-35, -76],
    [-30, -86]], "drop": 60}

# --- the ground floor --------------------------------------------------------

area("courtyard", "Courtyard", "open", 0, 4, (-36, -46, 36, -14))
area("priory_garden", "Priory garden", "open", 0, 4, (-63, -63, -37, -31))
area("stable_yard", "Stable yard", "open", 0, 4, (37, -63, 63, -31))
area("inner_court", "Inner court", "open", 0, 4, (-21, 14, 24, 44))
area("graveyard", "Graveyard", "open", 0, 4, (-63, 21, -37, 60))
area("gallows_yard", "Gallows yard", "open", 0, 4, (37, 14, 63, 60))
area("ruined_hall", "Ruined hall", "open", 0, 6, (-14, 45, 14, 60))
way("west_lane", "West lane", "alley", 0, 4, 6, [[-40, -30], [-40, 20]])
way("east_lane", "East lane", "alley", 0, 4, 6, [[40, -30], [40, 13]])

area("gate_passage", "Gate passage", "safe", 0, 5, (-4, -63, 4, -47))
area("guard_room", "Guard room", "safe", 0, 5, (-20, -63, -5, -47))
area("armoury", "Armoury", "safe", 0, 5, (5, -63, 20, -47))
area("smithy", "Smithy", "safe", 0, 5, (-36, -63, -21, -47), roof_rise=8)
area("stables", "Stables", "safe", 0, 5, (21, -63, 36, -47), roof_rise=8)
area("entrance_hall", "Entrance hall", "safe", 0, 5, (-12, -13, 12, 13))
area("kitchen", "Kitchen", "safe", 0, 5, (13, -13, 36, -1))
area("wine_store", "Wine store", "safe", 0, 5, (13, 0, 36, 13))
area("servants_hall", "Servants' hall", "safe", 0, 5, (-36, -13, -13, -1))
area("trophy_room", "Trophy room", "safe", 0, 5, (-36, 0, -13, 13))
area("chapel", "Chapel", "safe", 0, 11, (-60, -28, -44, 8), roof_rise=12)
area("sacristy", "Sacristy", "safe", 0, 5, (-60, 9, -44, 20))
area("barracks", "Barracks", "safe", 0, 5, (44, -28, 60, -6))
area("infirmary", "Infirmary", "safe", 0, 5, (44, -5, 60, 8))
area("tower_base", "Tower, ground floor", "safe", 0, 5, (-36, 14, -22, 26))
area("refectory", "Refectory", "safe", 0, 5, (-36, 31, -22, 44))
area("scriptorium", "Scriptorium", "safe", 0, 5, (25, 14, 36, 44))
area("mausoleum", "Mausoleum", "safe", 0, 5, (-36, 45, -15, 60), roof_rise=9)
area("torture_chamber", "Torture chamber", "safe", 0, 5, (15, 45, 36, 60))

# --- the first floor ---------------------------------------------------------

area("gatehouse", "Gatehouse hall", "safe", 6, 5, (-20, -63, 20, -47), under="open")
area("organ_loft", "Organ loft", "safe", 6, 5, (-60, 1, -44, 8), within="chapel", under="open")
area("sacristy_terrace", "Priests' terrace", "open", 6, 1.2, (-60, 9, -44, 20), under="open")
area("west_bridge", "West bridge", "open", 6, 1.2, (-43, 9, -37, 13), under="open")
area("east_bridge", "East bridge", "open", 6, 1.2, (37, 0, 43, 4), under="open")
area("east_terrace", "East terrace", "open", 6, 1.2, (44, -5, 60, 8), under="open")
area("barracks_loft", "Barracks loft", "safe", 6, 5, (44, -28, 60, -6), roof_rise=10, under="open")
area("great_hall", "Great hall", "safe", 6, 11, (-24, -13, 24, 13), under="open")
area("council_chamber", "Council chamber", "safe", 6, 5, (-36, -13, -25, 13), under="open")
area("solar", "Lord's chamber", "safe", 6, 5, (25, -13, 36, 13), under="open")
area("balcony", "Balcony", "open", 6, 1.2, (-10, 14, 10, 18), under="open")
area("tower_study", "Tower study", "safe", 6, 5, (-36, 14, -22, 26), under="open")
area("dormitory", "Dormitory", "safe", 6, 5, (-36, 31, -22, 44), roof_rise=8, under="open")
area("long_gallery", "Long gallery", "safe", 6, 5, (25, 14, 36, 44), roof_rise=8, under="open")
area("high_walk", "High walk", "open", 6, 1.2, (-21, 40, 24, 44), under="open")
area("red_chamber", "Red chamber", "safe", 6, 5, (15, 45, 36, 60), roof_rise=9, under="open")

# --- the second floor --------------------------------------------------------

area("portcullis_room", "Portcullis room", "safe", 12, 5, (-8, -63, 8, -47), roof_rise=10, under="open")
area("gate_terrace_west", "West gate terrace", "open", 12, 1.2, (-20, -63, -9, -47), under="open")
area("gate_terrace_east", "East gate terrace", "open", 12, 1.2, (9, -63, 20, -47), under="open")
area("bridge", "High bridge", "open", 12, 1.2, (12, -46, 16, -14), under="open")
area("hall_gallery", "Gallery of the great hall", "safe", 12, 5,
     [(-24, -13), (24, -13), (24, 13), (20, 13), (20, -7), (-20, -7), (-20, 13), (-24, 13)],
     within="great_hall", under="open")
area("red_room", "Room of red glass", "safe", 12, 5, (-36, -13, -25, 13), under="open")
area("library", "Library", "safe", 12, 5, (25, -13, 36, 13), under="open")
area("alchemist", "Alchemist's room", "safe", 12, 5, (-36, 14, -22, 26), under="open")

# --- the third floor and the tower -------------------------------------------

area("throne_room", "Throne room", "safe", 18, 7, (-24, -13, 24, 13), roof_rise=12, under="open")
area("west_terrace", "West roof terrace", "open", 18, 1.2, (-36, -13, -25, 13), under="open")
area("east_roof", "East roof terrace", "open", 18, 1.2, (25, -13, 36, 13), under="open")
area("clock_room", "Clock room", "safe", 18, 5, (-36, 14, -22, 26), under="open")
area("bell_room", "Bell room", "safe", 24, 5, (-36, 14, -22, 26), under="open")
area("tower_top", "Tower top", "open", 30, 1.2, (-36, 14, -22, 26), arcade=6.5, under="open")

# --- the catacombs -----------------------------------------------------------

area("bone_hall", "Bone hall", "crypt", -8, 4.2, (-15, -44, 15, -27))
area("burial_hall", "Burial hall", "crypt", -8, 4.2, (-36, -22, -18, 0))
area("flooded_crypt", "Flooded crypt", "crypt", -8, 4.2, (-60, -20, -46, 19))
area("kings_tomb", "King's tomb", "crypt", -8, 4.2, (-11, -14, 13, 10))
area("wine_cellar", "Wine cellar", "crypt", -8, 4.2, (20, -12, 36, 13))
area("plague_pit", "Plague pit", "crypt", -8, 4.2, (-8, 22, 16, 42))
area("vault", "Vault of the dead", "crypt", -8, 4.2, (-36, 44, -15, 60))
T = dict(width=3, floor=-8, height=3.5, kind="hall")
way("bone_tunnel", "Bone tunnel", path=[[-16, -36], [-27, -36], [-27, -23]], **T)
way("drowned_tunnel", "Drowned tunnel", path=[[-37, -10], [-41, -10], [-41, -2], [-45, -2]], **T)
way("smugglers_tunnel", "Smugglers' tunnel", path=[[16, -30], [27, -30], [27, -21], [31, -21], [31, -13]], **T)
way("royal_tunnel", "Royal tunnel", path=[[0, -26], [0, -21], [5, -21], [5, -15]], **T)
way("plague_tunnel", "Plague tunnel", path=[[2, 11], [2, 15], [7, 15], [7, 21]], **T)
way("cellar_tunnel", "Cellar tunnel", path=[[34.5, 14], [34.5, 26], [22, 26], [22, 40.5], [17, 40.5]], **T)
way("monks_tunnel", "Monks' tunnel",
    path=[[-53, 20], [-53, 32], [-45, 32], [-45, 47], [-37, 47]], **T)
way("grave_tunnel", "Grave tunnel", path=[[-14, 50], [-2, 50], [-2, 43]], **T)

# --- doors on the ground floor -----------------------------------------------

GATE = dict(width=4, height=3.5)
door("gate_passage", "south_road", 0, **GATE)
door("gate_passage", "courtyard", 0, **GATE)
door("gate_passage", "guard_room", -52)
door("gate_passage", "armoury", -50)
door("guard_room", "courtyard", -10)
door("armoury", "courtyard", 13)
door("guard_room", "smithy", -48.5)
door("armoury", "stables", -48.5)
door("smithy", "courtyard", -29)
door("stables", "courtyard", 29)
door("smithy", "priory_garden", -55, width=3)
door("stables", "stable_yard", -55, width=3)
door("priory_garden", "courtyard", -40, **GATE)
door("stable_yard", "courtyard", -41, **GATE)
door("priory_garden", "west_lane", -40, type="path", width=4)
door("stable_yard", "east_lane", 40, type="path", width=4)
door("priory_garden", "chapel", -52, width=3, height=4)
door("stable_yard", "barracks", 52, width=3)
door("courtyard", "west_lane", -20, **GATE)
door("courtyard", "east_lane", -20, **GATE)
door("courtyard", "entrance_hall", 0, width=4, height=4)
door("west_lane", "chapel", -15, width=5, height=4, broken=True)
door("west_lane", "servants_hall", -7)
door("west_lane", "trophy_room", 6)
door("west_lane", "sacristy", 14)
door("west_lane", "graveyard", -40, type="path", width=4)
door("east_lane", "barracks", -15, width=3)
door("east_lane", "kitchen", -7)
door("east_lane", "wine_store", 6)
door("east_lane", "infirmary", 2)
door("east_lane", "gallows_yard", 40, type="path", width=4)
door("chapel", "sacristy", -48)
door("sacristy", "graveyard", -50)
door("entrance_hall", "kitchen", -9.5)
door("entrance_hall", "servants_hall", -9.5)
door("entrance_hall", "wine_store", 10)
door("entrance_hall", "trophy_room", 10)
door("entrance_hall", "inner_court", 0, width=4, height=4)
door("kitchen", "wine_store", 20)
door("servants_hall", "trophy_room", -20)
door("trophy_room", "tower_base", -30)
door("tower_base", "inner_court", 20)
door("wine_store", "scriptorium", 33)
door("barracks", "infirmary", 50)
door("infirmary", "gallows_yard", 54)
door("scriptorium", "inner_court", 24, width=3)
door("scriptorium", "gallows_yard", 38)
door("scriptorium", "torture_chamber", 28)
door("refectory", "inner_court", 36, width=3)
door("refectory", "graveyard", 37)
door("refectory", "mausoleum", -30)
door("mausoleum", "graveyard", 52, width=3)
door("mausoleum", "ruined_hall", 54)
door("ruined_hall", "inner_court", 0, width=5, height=4)
door("ruined_hall", "torture_chamber", 52)
door("ruined_hall", "north_field", 0, width=6, height=4.5)
door("torture_chamber", "gallows_yard", 52)
door("graveyard", "west_ridge", 50, width=5, height=3.5)
door("gallows_yard", "east_village", 50, width=5, height=3.5)

# Walled-up doors that a charging Tyrant breaks open (tools/game_breakable.js): two from the north wing straight into the
# courtyard, where the humans start and hold out, and one from the inner court into the west wing, so vampires coming from
# the north have a way round the entrance hall. Closed until then: no rule counts them as ways.
door("servants_hall", "courtyard", -15, width=3, breakable=True)
door("kitchen", "courtyard", 15, width=3, breakable=True)
door("trophy_room", "inner_court", -17, width=3, breakable=True)
# More of them (2026-12-21): a third way into the red chamber
# upstairs (one door, one stair), and a short way in from the north field and both villages, where the vampires come from.
# Spots beside a staircase, a buttress, a niche or a station are taken: the plan check says so.
door("red_chamber", "long_gallery", 30.5, width=3, breakable=True)
door("gallows_yard", "scriptorium", 16.5, width=3, breakable=True)
door("tower_base", "graveyard", 23.5, width=3, breakable=True)
door("torture_chamber", "north_field", 17, width=3, breakable=True)

# --- doors higher up ---------------------------------------------------------

door("organ_loft", "sacristy_terrace", -52)
door("sacristy_terrace", "west_bridge", 11, type="path", width=3)
door("west_bridge", "council_chamber", 11)
door("council_chamber", "great_hall", 9, width=3)
door("council_chamber", "tower_study", -30)
door("great_hall", "solar", 9, width=3)
door("great_hall", "balcony", 0, width=10, height=5, broken=True)      # the whole middle of the north wall is down
door("solar", "long_gallery", 32)
door("solar", "east_bridge", 2)
door("east_bridge", "east_terrace", 2, type="path", width=3)
door("east_terrace", "barracks_loft", 50)
door("dormitory", "high_walk", 42)
door("high_walk", "long_gallery", 42)
door("high_walk", "red_chamber", 20)
door("portcullis_room", "gate_terrace_west", -60)
door("portcullis_room", "gate_terrace_east", -60)
door("gate_terrace_east", "bridge", 14, type="path", width=3)
door("bridge", "hall_gallery", 14, width=3)
door("hall_gallery", "red_room", 9)
door("hall_gallery", "library", 9, width=5, height=4, broken=True)
door("red_room", "alchemist", -30)
door("throne_room", "west_terrace", 0, width=10, height=5, broken=True)   # both end walls of the throne room have fallen
door("throne_room", "east_roof", 0, width=10, height=5, broken=True)
door("west_terrace", "clock_room", -30)

# --- stairs ------------------------------------------------------------------

stairs("guard_room", "gatehouse", [[-18, -61, 0], [-18, -50, 6]], width=4)
stairs("armoury", "gatehouse", [[18, -61, 0], [18, -50, 6]], width=4)
stairs("gatehouse", "gate_terrace_west", [[-10.25, -61, 6], [-10.25, -50, 12]])
stairs("gatehouse", "gate_terrace_east", [[10.25, -61, 6], [10.25, -50, 12]])
stairs("entrance_hall", "great_hall", [[-10, -6, 0], [-10, 6, 6]], width=4)
stairs("entrance_hall", "great_hall", [[10, -6, 0], [10, 6, 6]], width=4)
links[-1]["id"] += "_east"
stairs("servants_hall", "council_chamber", [[-22.5, -11.75, 0], [-33.5, -11.75, 6]])
stairs("kitchen", "solar", [[22.5, -11.75, 0], [33.5, -11.75, 6]])
stairs("great_hall", "hall_gallery", [[-8, 11.75, 6], [-20, 11.75, 12]])
stairs("great_hall", "hall_gallery", [[8, 11.75, 6], [20, 11.75, 12]])
links[-1]["id"] += "_east"
stairs("hall_gallery", "throne_room", [[-17, -11, 12], [-5, -11, 18]], width=4)
stairs("council_chamber", "red_room", [[-26.25, -8, 6], [-26.25, 4, 12]])
stairs("solar", "library", [[26.25, -8, 6], [26.25, 4, 12]])
stairs("red_room", "west_terrace", [[-34.75, -8, 12], [-34.75, 4, 18]])
stairs("library", "east_roof", [[34.75, -8, 12], [34.75, 4, 18]])
stairs("inner_court", "balcony", [[22, 15.75, 0], [10, 15.75, 6]])
# 2.2 m clear of the wall: at 1.2 m a Tyrant could not come out of the refectory door (tests/js/test_tyrant.js)
stairs("inner_court", "high_walk", [[-17, 28, 0], [-17, 40, 6]], width=3)
stairs("chapel", "organ_loft", [[-58.75, -11, 0], [-58.75, 1, 6]])
stairs("barracks", "barracks_loft", [[58.75, -25, 0], [58.75, -13, 6]])
stairs("scriptorium", "long_gallery", [[34.75, 20, 0], [34.75, 32, 6]])
stairs("refectory", "dormitory", [[-34, 32.25, 0], [-24, 32.25, 6]])
stairs("torture_chamber", "red_chamber", [[20, 58.75, 0], [31, 58.75, 6]])
for low, high in (("tower_base", "tower_study"), ("tower_study", "alchemist"), ("alchemist", "clock_room"),
                  ("clock_room", "bell_room"), ("bell_room", "tower_top")):
    z = by_id[low]["floor"]
    stairs(low, high, [[-34.75, 26, z], [-34.75, 28.25, z], [-33.5, 28.25, z], [-24.5, 28.25, z + 6],
                       [-23.25, 28.25, z + 6], [-23.25, 26, z + 6]], covered=True, height=TYRANT_HEADROOM)

# --- ways into the catacombs -------------------------------------------------
# All in the north and the middle: humans start in the south, and must not get down there first.

stairs("sacristy", "flooded_crypt", [[-58.75, 18, 0], [-58.75, 3, -8]], height=TYRANT_HEADROOM)
stairs("wine_store", "wine_cellar", [[16, 11.75, 0], [31, 11.75, -8]], height=TYRANT_HEADROOM)
stairs("mausoleum", "vault", [[-33, 58.75, 0], [-18, 58.75, -8]], height=TYRANT_HEADROOM)
stairs("inner_court", "plague_pit", [[14.75, 23, 0], [14.75, 38, -8]], height=TYRANT_HEADROOM)
shafts.append({"id": "broken_floor", "name": "Broken floor", "rect": [-3, 28, 3, 34], "from": -3.8, "to": 0})

D = dict(width=3, height=3.2)
tunnel_door("bone_hall", "bone_tunnel", (-15, -36), (-16, -36), **D)
tunnel_door("bone_tunnel", "burial_hall", (-27, -23), (-27, -22), **D)
tunnel_door("burial_hall", "drowned_tunnel", (-36, -10), (-37, -10), **D)
tunnel_door("drowned_tunnel", "flooded_crypt", (-45, -2), (-46, -2), **D)
tunnel_door("bone_hall", "smugglers_tunnel", (15, -30), (16, -30), **D)
tunnel_door("smugglers_tunnel", "wine_cellar", (31, -13), (31, -12), **D)
tunnel_door("bone_hall", "royal_tunnel", (0, -27), (0, -26), **D)
tunnel_door("royal_tunnel", "kings_tomb", (5, -15), (5, -14), **D)
tunnel_door("kings_tomb", "plague_tunnel", (2, 10), (2, 11), **D)
tunnel_door("plague_tunnel", "plague_pit", (7, 21), (7, 22), **D)
tunnel_door("wine_cellar", "cellar_tunnel", (34.5, 13), (34.5, 14), **D)
tunnel_door("cellar_tunnel", "plague_pit", (17, 40.5), (16, 40.5), **D)
tunnel_door("flooded_crypt", "monks_tunnel", (-53, 19), (-53, 20), **D)
tunnel_door("monks_tunnel", "vault", (-37, 47), (-36, 47), **D)
tunnel_door("vault", "grave_tunnel", (-15, 50), (-14, 50), **D)
tunnel_door("grave_tunnel", "plague_pit", (-2, 43), (-2, 42), **D)
door("burial_hall", "kings_tomb", -8, **D)
door("kings_tomb", "wine_cellar", -4, **D)

# --- pillars and things to hide behind ---------------------------------------

pillars("entrance_hall", (-5, 5), (-8, 0, 8))
pillars("great_hall", (-13, 13), (-2, 5), height=11)
pillars("great_hall", (-4.5, 4.5), (-6.4,), size=1.0, height=5.5)
pillars("throne_room", (-17, -9, 9, 17), (-6, 6))
pillars("chapel", (-56, -48), (-23, -17, -11, -5), height=11)
pillars("gatehouse", (-5, 5), (-55,))
pillars("guard_room", (-12,), (-55,))
pillars("armoury", (13,), (-55,))
pillars("barracks", (52,), (-22, -14))
pillars("scriptorium", (29.5,), (20, 32, 40))
pillars("bone_hall", (-9, -3, 3, 9), (-39, -32))
pillars("burial_hall", (-31, -23), (-17, -11, -5))
pillars("flooded_crypt", (-55, -50), (-15, -9, -3, 9, 15))
pillars("kings_tomb", (-6, 8), (-9, -1, 5))
pillars("wine_cellar", (24.5, 30.5), (-7, 0, 6))
pillars("plague_pit", (-4.5, 8), (26, 38))
pillars("vault", (-30, -22), (49, 55))
pillars("inner_court", (-8, 8), (17.2,), size=1.0, height=5.5)
pillars("inner_court", (-12, -5, 5, 12, 20), (40.6,), size=1.0, height=5.5)
solid("pier", "Bridge pier", (12.5, -39, 15.5, -37), 0, 11.5)
solid("pier", "Bridge pier", (12.5, -24, 15.5, -22), 0, 11.5)

solid("fountain", "Fountain of blood", (-3, -32, 3, -26), 0, 1.1)
solid("horse", "Rearing horse", (-0.9, -29.9, 0.9, -28.1), 1.1, 3.5)
for x, y, w, d, h in ((-24, -38, 7, 1, 1.6), (-24, -37, 1, 4, 2.4), (-15, -22, 6, 1, 1.6), (21, -25, 7, 1, 1.6),
                      (27, -30, 1, 5, 2.4), (-6, -42, 1, 4, 1.4)):
    solid("ruin", "Broken wall", (x, y, x + w, y + d), 0, h)
for x, y, w, d, h in ((-14, 21, 1, 6, 1.6), (-14, 27, 4, 1, 2.2), (6, 20, 5, 1, 1.6), (-12, 34, 5, 1, 1.4)):
    solid("ruin", "Broken wall", (x, y, x + w, y + d), 0, h)
for x, y, w, d, h in ((-9, 49, 1, 5, 3), (7, 48, 5, 1, 1.6), (4, 55, 1, 3, 2.4)):
    solid("ruin", "Broken wall", (x, y, x + w, y + d), 0, h)
for y in (27, 33, 39, 45, 55):
    for x in (-58, -52, -46):
        solid("tomb", "Tomb", (x, y, x + 2.4, y + 1.1), 0, 1.1)
solid("scaffold", "Gallows", (47, 34, 54, 41), 0, 1.5)
for x, y in ((42, 22), (57, 24), (42, 54), (58, 45)):
    solid("crates", "Crates", (x, y, x + 2, y + 1.6), 0, 1.3)
for x, y in ((-57, -50), (-44, -56), (-58, -38), (-46, -38)):
    solid("planter", "Stone planter", (x, y, x + 3, y + 1.5), 0, 1.2)
for x, y in ((42, -57), (55, -48), (57, -37), (43, -47)):
    solid("crates", "Crates", (x, y, x + 2.2, y + 1.6), 0, 1.4)
for x, y in ((-42.8, -10.5), (-38.4, -25.5), (-42.8, 3)):
    solid("buttress", "Buttress", (x, y, x + 1.2, y + 1.2), 0, 4)
for x, y in ((41.6, -10), (37.2, -25.5), (41.6, 8)):
    solid("buttress", "Buttress", (x, y, x + 1.2, y + 1.2), 0, 4)
solid("sarcophagus", "King's sarcophagus", (-0.6, -3, 2.6, -1.4), -8, 1.2)
for x, y in ((-34, -20), (-28.4, -14), (-34, -8), (-21.5, -3)):
    solid("sarcophagus", "Sarcophagus", (x, y, x + 2.4, y + 1.1), -8, 1.1)
for x, y in ((22, -10.5), (33, -8), (33, 2)):
    solid("barrels", "Wine barrels", (x, y, x + 2, y + 2.4), -8, 1.6)
solid("dais", "Throne", (-1.2, 10.4, 1.2, 12.4), 18, 2.6)
solid("altar", "Altar", (-53.5, 5.6, -50.5, 6.8), 0, 1.1)

# --- the strong rooms are ruins: who holds one is attacked from above and through its fallen walls ---
# (in a bot match the humans sat in the gatehouse for ten minutes and no vampire got to them)

hole("fallen_terrace_west", "Fallen floor of the west gate terrace", "gatehouse", (-15.5, -58, -12.5, -53), heap=(-15, -57, -13, -54, 0.8))
hole("fallen_terrace_east", "Fallen floor of the east gate terrace", "gatehouse", (12.5, -58, 15.5, -53), heap=(13, -57, 15, -54, 0.8))
hole("fallen_throne_floor", "Fallen floor of the throne room", "great_hall", (-5, -3, 5, 4), heap=(-3.5, -1.5, 3.5, 2.5, 1.2))
hole("fallen_roof_terrace", "Fallen floor of the east roof terrace", "library", (28.5, 6, 32.5, 11), heap=(29.5, 7.5, 31.5, 9.5, 0.8))

# --- real openings in the walls: lookouts for humans, ways in for vampires ----

for x in (-15, 15):
    window("gatehouse", x, -47)
for x in (-5.5, 5.5):
    breach("gatehouse", x, -47, 4, 4.5)      # over the courtyard: 6 m of wall to climb, then in; tall enough for a
                                             # Tyrant over the edge under the stones that hang from the top (4.1 m clear)
for x in (-14, -7, 7, 14):
    window("gatehouse", x, -63)
for x in (-18, -6, 6, 18):
    window("great_hall", x, -13, sill=1.2)
for x in (-18, -10, 10, 18):
    window("throne_room", x, -13, width=1.8, height=4)
    window("throne_room", x, 13, width=1.8, height=4)
for y in (-21, -2):
    window("chapel", -60, y, width=1.6, sill=2.5, height=5)
window("chapel", -44, -6, sill=2.5, height=5)
breach("chapel", -60, -16, 5, 5)             # the west wall, from the ledge outside straight into the nave
window("library", 36, -10)
window("library", 36, 8)
window("solar", 36, -5)
window("red_room", -36, -10)
window("red_room", -36, 9)
window("council_chamber", -36, -3)
window("long_gallery", 36, 18)
window("long_gallery", 36, 36)
window("long_gallery", 25, 22)
window("long_gallery", 25, 32)
window("dormitory", -36, 38)
window("dormitory", -22, 36)
window("barracks_loft", 60, -20)
window("barracks_loft", 44, -17)
window("red_chamber", 24, 60)
window("red_chamber", 36, 52)
window("refectory", -36, 41.5)
window("tower_study", -36, 20)
window("alchemist", -36, 20)
window("alchemist", -22, 20)
window("clock_room", -36, 20)
window("clock_room", -22, 20)
window("bell_room", -36, 17)
window("bell_room", -22, 17)
window("portcullis_room", 0, -63)
window("portcullis_room", 0, -47)
window("infirmary", 60, 0)
window("barracks", 60, -10)

# --- supply stations: only under the open sky and in the catacombs, each in a sheltered place at a wall. With one in a
#     room upstairs the humans never have to leave that room, and with one in the yard where they start neither. So they
#     are a ring through the ground between the teams: a used one needs two minutes to fill up, and the next is a short run away ---

station("courtyard", -9, -14, 270)               # east of the wall the Tyrant breaks, not in front of it
station("west_lane", -43, -3, 0)
station("east_lane", 43, -4.5, 180)
station("balcony", -8.2, 14, 90)             # in the middle of everything, 6 m up: vampires dive on whoever uses it
station("inner_court", -19.7, 44, 270)
station("graveyard", -37, 44.3, 180)
station("gallows_yard", 63, 32.8, 180)
station("bone_hall", -5.7, -44, 90)
station("kings_tomb", 13, -12.7, 180)
station("wine_cellar", 20, 5.3, 0)

# --- start spots: the humans defend the castle, the vampires come from outside and from below. Humans start in the
#     yards: bots stay where they start, and a start under a roof was a room nobody could take ---

start("human", "courtyard", 90, [(-7.5, -44.5), (-4.5, -44.5), (4.5, -44.5), (7.5, -44.5)])
start("human", "priory garden", 45, [(-60, -60), (-56, -60), (-60, -56), (-56, -56)])
start("human", "stable yard", 135, [(60, -60), (56, -60), (60, -56), (56, -56)])
start("vampire", "north field", 270, [(-6, 84), (-2, 84), (2, 84), (6, 84)])
start("vampire", "west ridge", 315, [(-88, 60), (-84, 60), (-88, 56), (-84, 56)])
start("vampire", "burnt village", 225, [(88, 60), (84, 60), (88, 56), (84, 56)])
start("vampire", "vault", 270, [(-20.5, 56), (-19, 56), (-17.5, 56), (-16, 56)], -8)   # 100 m from the courtyard, and nearer to every crypt than the humans

# --- points for the grappling hook: quick ways up for humans, never to the tower --

grapple("gate_terrace_west", (-14, -46.4), (-14, -48.6))
grapple("gate_terrace_east", (18.2, -46.4), (18.2, -48.6))
grapple("bridge", (11.4, -30), (13.2, -30))
grapple("sacristy_terrace", (-52, 20.6), (-52, 18.4))
grapple("east_terrace", (52, 8.6), (52, 6.4))
grapple("high_walk", (-8, 44.6), (-8, 42.6))
grapple("balcony", (7, 18.6), (7, 16.6))
grapple("west_terrace", (-36.6, 8), (-34.4, 8))


# Light for the game (the preview has its own): the last of the sun, low in the west, under a cold sky.
SKY = {"brightness": 0.35, "color": [130, 138, 200]}
SUN = {"brightness": 1.6, "color": [255, 150, 90], "yaw": 42, "pitch": -11}       # the last light, from the south-west like in the preview
FOG = {"density": 0.03, "falloff": 0.15, "height": 0, "most": 0.85, "start": 8, "color": [94, 68, 73], "light": [190, 90, 50]}
# The square of ground on the game's small map: the whole plateau (x -108..108, y -101..105) with a little room around it.
RADAR = {"centre": [0, 2], "size": 224}


def write():
    return planner.text(plateau, RADAR, SKY, SUN, FOG)


if __name__ == "__main__":
    planner.save("castle", plateau=plateau, radar=RADAR, sky=SKY, sun=SUN, fog=FOG)
