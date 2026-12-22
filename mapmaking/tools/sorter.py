"""The sorter: where a match starts for each team.

In team deathmatch the game lets both teams use every start point, as long as no enemy is near. The castle
wants vampires to come from outside and from the catacombs, and humans from inside. So all start points are
in black shafts far below the cliff, and every shaft sorts by the game's own walls for one team:

      |start|            humans slide down a slope that lets vampires through, and through
      |     |______      a gate that stops vampires, into the right half
      |  \\  :      |
      |   \\ :      |     each half ends in teleporters to that team's places. There are three on
      | V  |  H    |     top of each other, for when somebody stands at the place already
      |____|_______|

All in layout metres, x = east, y = north, z = up.
"""
BOTTOM = -120.0      # far under the cliff, so every start is more than the game's 4000 units from any enemy
HALL = 1.25          # half the width of one half of a shaft
WALL = 0.1           # between the halves
TALL = 14.0          # height of a shaft
SLOPE = (10.6, 5.9)  # where the slope begins and ends, above the bottom
GATE = (5.8, 11.0)   # the opening between the halves
REACH, HALF = 1.0, 0.6            # radius and half height of a teleporter
LEVELS = (4.2, 2.7, 1.2)
APART = (8.0, 6.0)   # from shaft to shaft
ROW = 6


def sorter(spawns):
    """shafts: [{start, slope: (top, foot), gate, open: [...], teleporters: [{pos, to}]}], places: [{team, spot, pos, yaw, tag}]"""
    spots, places = {"human": [], "vampire": []}, []
    for s in spawns:
        if s["spot"] not in spots[s["team"]]:
            spots[s["team"]].append(s["spot"])
        places.append(dict(s, tag=f"{s['team']}_{spots[s['team']].index(s['spot'])}"))
    count = 2 * len(spots["human"]) * len(spots["vampire"])     # every pair of spots twice
    shafts = []
    for i in range(count):
        x, y, z = (i % ROW - (ROW - 1) / 2) * APART[0], (i // ROW - (count / ROW - 1) / 2) * APART[1], BOTTOM
        right = x + 2 * HALL + WALL
        shafts.append({
            "start": [x, y, z + TALL - 2.6],
            "slope": ([x - HALL, y, z + SLOPE[0]], [x + HALL + WALL, y, z + SLOPE[1]]),
            "gate": {"rect": [x + HALL, y - HALL, x + HALL + WALL, y + HALL], "floor": z + GATE[0], "top": z + GATE[1]},
            "open": [{"rect": [x - HALL, y - HALL, x + HALL, y + HALL], "floor": z, "top": z + TALL},
                     {"rect": [x + HALL + WALL, y - HALL, right + HALL, y + HALL], "floor": z, "top": z + GATE[1]},
                     {"rect": [x + HALL, y - HALL, x + HALL + WALL, y + HALL], "floor": z + GATE[0], "top": z + GATE[1]}],
            "teleporters": [{"pos": [px, y, z + level], "to": f"{team}_{i % len(spots[team])}"}
                            for team, px in (("vampire", x), ("human", right)) for level in LEVELS]})
    return {"shafts": shafts, "places": places}
