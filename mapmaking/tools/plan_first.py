#!/usr/bin/env python3
"""A first map: small, but with one of everything a match needs. Copy this file to start a map of your own.

    python3 tools/plan_first.py        writes layout/first.json

Humans start in the courtyard in the south, vampires in the field in the north. Between them stands one house: a hall,
a kitchen beside it, a great hall over the hall and a terrace over the kitchen. Metres; x east, y north, z up.
"""
from planner import *  # noqa: F401,F403 (area, door, stairs and the other words are explained in tools/planner.py)

# areas: id, name, kind, floor, height, (west, south, east, north). There is always 1 m of wall between two areas
area("courtyard", "Courtyard", "open", 0, 4, (-20, -40, 27, -16))
area("entrance_hall", "Entrance hall", "safe", 0, 5, (-12, -15, 12, 1))
area("kitchen", "Kitchen", "safe", 0, 5, (13, -15, 27, 1))
area("inner_court", "Inner court", "open", 0, 4, (-20, 2, 27, 22))
area("north_field", "North field", "outside", 0, 0, (-20, 23, 20, 48))
area("great_hall", "Great hall", "safe", 6, 6, (-12, -15, 12, 1), roof_rise=8, under="open")
area("east_terrace", "Terrace", "open", 6, 1.2, (13, -15, 27, 5), under="open")    # 4 m wider than the kitchen: a balcony

# the rock it all stands on: counter-clockwise, at least 7 m away from every wall
rock = {"outline": [[-30, -48], [0, -52], [36, -48], [37, 0], [36, 30], [30, 52], [0, 57], [-30, 52], [-29, 0]], "drop": 60}

# doors: from, to, where along the wall
door("courtyard", "entrance_hall", 0, width=4, height=4)
door("entrance_hall", "inner_court", 0, width=4, height=4)
door("entrance_hall", "kitchen", -11)
door("kitchen", "inner_court", 16, width=3)
door("inner_court", "north_field", 0, width=6, height=3.5)
door("great_hall", "east_terrace", -3, width=3)
door("kitchen", "courtyard", 19, width=3, breakable=True)      # walled up until a charging Tyrant breaks it

stairs("entrance_hall", "great_hall", [[-9.5, -13, 0], [-9.5, -2, 6]], width=4)
stairs("inner_court", "east_terrace", [[24, 17, 0], [24, 5, 6]], width=3)   # arrives at the terrace's north edge

window("great_hall", -6, -15, sill=1.2)
window("great_hall", 6, -15, sill=1.2)
breach("great_hall", 4, 1, 5, 4.5)                             # fallen wall over the inner court: vampires climb in here

pillars("great_hall", (0,), (-8,))
solid("ruin", "Broken wall", (-8, 10, -3, 11), 0, 1.6)
solid("ruin", "Broken wall", (6, 13, 7, 18), 0, 2.4)
solid("crates", "Crates", (12, -28, 14, -26.4), 0, 1.4)

station("inner_court", -20, 12, 0)                             # health and ammo, its back at the west wall, facing east
grapple("east_terrace", (20, -15.6), (20, -13.4))              # hook for the rope, and where it sets you down

start("human", "courtyard", 90, [(-6, -38), (-2, -38), (2, -38), (6, -38)])
start("vampire", "north field", 270, [(-6, 44), (-2, 44), (2, 44), (6, 44)])

if __name__ == "__main__":
    save("first", plateau=rock,
         radar={"centre": [3, 2], "size": 120},                                         # the ground the small map shows
         sky={"brightness": 0.35, "color": [130, 138, 200]},
         sun={"brightness": 1.6, "color": [255, 150, 90], "yaw": 42, "pitch": -11},
         fog={"density": 0.03, "falloff": 0.15, "height": 0, "most": 0.85, "start": 8, "color": [94, 68, 73], "light": [190, 90, 50]})
