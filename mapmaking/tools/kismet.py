#!/usr/bin/env python3
"""Rules for a packed map, as the editor's Kismet makes them: when something happens to a thing of the map, other
things show, hide or stop blocking. The editor's text import leaves Kismet out, so they are written into the packed map.

    python3 tools/kismet.py <in.upk> <out.upk> <rules.json>

rules.json is a list of rules:
    {"when": "loaded" | "damaged" | "touched", "of": <thing>, "at least": <damage, default 1>, "faster than": <speed>,
     "across": "x" | "y", "do": [{"show": <thing>} | {"hide": <thing>} | {"pass": <thing>} | {"block": <thing>} | {"off": <thing>}, ...]}
"loaded" fires once the map is loaded; "damaged" each time the thing takes that much damage, from anyone; "touched"
each time somebody comes into it (a volume); with "faster than", only somebody moving faster than that many units a
second (a charging Tyrant, not somebody walking); with "across" too, only the speed along that axis counts, either way (a
long fall beside a wall is fast, but not across it). "pass" lets everything through the thing, "block" stops it again;
"off" switches off a volume (it stops blocking), as the editor's Toggle does.
A thing is an object of the map named by its Tag or by its own name, such as InterpActor_3. Only things that can
change while the game runs, such as an InterpActor, can show, hide or let through.

How the engine keeps them: the level lists its sequences (behind its actors, its address, its BSP model and the
model's parts); a sequence lists its parts (events, actions, variables), each of which names the sequence; an event
names the thing it watches (Originator), and that thing lists the event (GeneratedEvents); an event's way out lists
the actions it leads to and by which of their ways in; an action finds its things through variables (VariableLinks).
"""
import json
import struct
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from mapfile import ACTOR, MapFile  # noqa: E402

STATE = 26               # an actor's properties begin behind the state of its script and its number
WHEN = {"loaded": ("SeqEvent_LevelLoaded", 3), "damaged": ("SeqEvent_TakeDamage", 1), "touched": ("SeqEvent_Touch", 3)}
DO = {"show": ("SeqAct_ToggleHidden", 1), "hide": ("SeqAct_ToggleHidden", 0),
      "pass": ("SeqAct_ChangeCollision", 0), "block": ("SeqAct_ChangeCollision", 0), "off": ("SeqAct_Toggle", 1)}


def _string(text):
    return struct.pack("<i", len(text) + 1) + text.encode("latin-1") + b"\0"


class Rules:
    def __init__(self, m):
        self.m = m
        self.level = m.find("Level")
        self.things = {}
        for i, (cls, name) in enumerate(m.package.exports):
            if ".PersistentLevel." in name and name.count(".") == 2:
                self.things[name.rsplit(".", 1)[1]] = i
                tag = self._tag(i)
                if tag:
                    self.things.setdefault(tag, i)
        self.seq = m.add(self._class("Sequence"), self.level + 1, "Main_Sequence", b"")
        self.parts, self.watched = [], {}

    def _class(self, name):
        return self.m.use("Core", "Class", f"Engine.{name}")

    def _tag(self, index):
        body = self.m.body(index)
        try:
            found, _ = self.m.properties(body, STATE)
        except (struct.error, IndexError):
            return None
        for key, a, _ in found:
            if key == "Tag":
                word, number = struct.unpack_from("<2i", body, a + 24)
                return self.m.names[word] + (f"_{number - 1}" if number else "")
        return None

    def thing(self, name):
        if name not in self.things:
            raise KeyError(f"no {name} in the map")
        return self.things[name] + 1

    def _struct_array(self, key, elements):
        return self.m.prop(key, "ArrayProperty", struct.pack("<i", len(elements)) + b"".join(b"".join(e) + self.m.none() for e in elements))

    def _part(self, cls, name, props):
        m = self.m
        ref = m.add(self._class(cls), self.seq, name, struct.pack("<i", -1) + b"".join(props) + m.ref("ParentSequence", self.seq) + m.none())
        self.parts.append(ref)
        return ref

    def _action(self, k, step):
        m = self.m
        (what, thing), = step.items()
        cls, way_in = DO[what]
        variable = self._part("SeqVar_Object", f"SeqVar_Object_{k}", [m.ref("ObjValue", self.thing(thing))])
        target = [m.ref("ExpectedType", self._class("SeqVar_Object")), m.refs("LinkedVariables", [variable]),
                  m.prop("LinkDesc", "StrProperty", _string("Target")), m.prop("PropertyName", "NameProperty", m.name("Targets"))]
        own = [self._struct_array("VariableLinks", [target])]
        if cls == "SeqAct_ChangeCollision":
            kind = "COLLIDE_NoCollision" if what == "pass" else "COLLIDE_BlockAll"
            own.append(m.prop("CollisionType", "ByteProperty", m.name(kind), struct_name="ECollisionType"))
        return self._part(cls, f"{cls}_{k}", own), way_in

    def _leads_to(self, ops):
        """one way out, leading to these (part, way in)"""
        m = self.m
        return [self._struct_array("Links", [[m.ref("LinkedOp", op), m.prop("InputLinkIdx", "IntProperty", struct.pack("<i", way))] for op, way in ops])]

    def _variable(self, kind, desc, name, linked, writes=False):
        m = self.m
        link = [m.ref("ExpectedType", self._class(kind)), m.refs("LinkedVariables", linked), m.prop("LinkDesc", "StrProperty", _string(desc))]
        if name:
            link.append(m.prop("PropertyName", "NameProperty", m.name(name)))
        return link + ([m.prop("bWriteable", "BoolProperty", True)] if writes else [])

    def _compare(self, name, value, limit, way, actions):
        """Compare Float of value with limit; its way out `way` leads to the actions"""
        m = self.m
        bound = self._part("SeqVar_Float", f"SeqVar_Float_{name}_limit", [m.prop("FloatValue", "FloatProperty", struct.pack("<f", float(limit)))])
        outs = [[] for _ in range(5)]                     # A <= B, A > B, A == B, A < B, A >= B
        outs[way] = self._leads_to(actions)
        return self._part("SeqCond_CompareFloat", f"SeqCond_CompareFloat_{name}", [
            self._struct_array("OutputLinks", outs),
            self._struct_array("VariableLinks", [self._variable("SeqVar_Float", "A", "ValueA", [value]),
                                                 self._variable("SeqVar_Float", "B", "ValueB", [bound])])])

    def _faster(self, k, limit, actions, across=None):
        """the one who came in -> Get Velocity -> Compare Float with the limit; "A > B" leads to the actions. Across an axis:
        Get Velocity -> Get Vector Components -> that part > limit, or < -limit"""
        m = self.m
        who = self._part("SeqVar_Object", f"SeqVar_Object_{k}_who", [])
        speed = self._part("SeqVar_Float", f"SeqVar_Float_{k}_speed", [])
        vect = []
        if across:
            vector = self._part("SeqVar_Vector", f"SeqVar_Vector_{k}_velocity", [])
            part = self._part("SeqVar_Float", f"SeqVar_Float_{k}_{across}", [])
            ahead, back = self._compare(f"{k}_ahead", part, limit, 1, actions), self._compare(f"{k}_back", part, -limit, 3, actions)
            parts = self._part("SeqAct_GetVectorComponents", f"SeqAct_GetVectorComponents_{k}", [
                self._struct_array("OutputLinks", [self._leads_to([(ahead, 0), (back, 0)])]),
                self._struct_array("VariableLinks", [self._variable("SeqVar_Vector", "Input Vector", "InVector", [vector])] +
                                   [self._variable("SeqVar_Float", a.upper(), a.upper(), [part] if a == across else [], True) for a in "xyz"])])
            vect, first = [vector], parts
        else:
            first = self._compare(k, speed, limit, 1, actions)
        speed_of = self._part("SeqAct_GetVelocity", f"SeqAct_GetVelocity_{k}", [
            self._struct_array("OutputLinks", [self._leads_to([(first, 0)])]),
            self._struct_array("VariableLinks", [self._variable("SeqVar_Object", "Target", "Targets", [who]),
                                                 self._variable("SeqVar_Float", "Velocity Mag", "VelocityMag", [speed], True),
                                                 self._variable("SeqVar_Vector", "Velocity Vect", "VelocityVect", vect, True)])])
        return [(speed_of, 0)], [self._struct_array("VariableLinks", [self._variable("SeqVar_Object", "Instigator", None, [who], True)])]

    def add(self, k, rule):
        m = self.m
        cls, ways_out = WHEN[rule["when"]]
        actions = [self._action(f"{k}_{j}", step) for j, step in enumerate(rule["do"])]
        own = []
        if "faster than" in rule:
            actions, own = self._faster(k, rule["faster than"], actions, rule.get("across"))
        own.append(self._struct_array("OutputLinks", [self._leads_to(actions)] + [[] for _ in range(ways_out - 1)]))
        if rule["when"] != "loaded":
            watched = self.thing(rule["of"])
            own += [m.ref("Originator", watched), m.prop("MaxTriggerCount", "IntProperty", struct.pack("<i", 0)),
                    m.prop("bPlayerOnly", "BoolProperty", False)]
            if rule["when"] == "damaged":
                own.append(m.prop("DamageThreshold", "FloatProperty", struct.pack("<f", float(rule.get("at least", 1)))))
        event = self._part(cls, f"{cls}_{k}", own)
        if rule["when"] != "loaded":
            self.watched.setdefault(watched, []).append(event)

    def finish(self):
        m = self.m
        m.refill(self.seq, struct.pack("<i", -1) + m.refs("SequenceObjects", self.parts) + m.none())
        for thing, events in self.watched.items():              # each thing lists the events that watch it
            body = m.body(thing - 1); found, end = m.properties(body, STATE)
            if any(key == "GeneratedEvents" for key, _, _ in found):
                raise ValueError("this thing has rules already")
            m.change(thing - 1, body[:end] + m.refs("GeneratedEvents", events) + body[end:])
        body = m.body(self.level); at = sequences_at(m, body)
        count, = struct.unpack_from("<i", body, at)
        m.change(self.level, body[:at] + struct.pack("<i", count + 1) + body[at + 4:at + 4 + 4 * count] + struct.pack("<i", self.seq) + body[at + 4 + 4 * count:])


def sequences_at(m, body):
    """where the level lists its sequences: behind its actors, its address (URL), its BSP model and the model's parts"""
    _, at = m.properties(body, 4); at += 8
    _, count = struct.unpack_from("<2i", body, at); at += 8 + 4 * count
    for _ in range(4):                                            # protocol, host, map, portal
        n, = struct.unpack_from("<i", body, at); at += 4 + max(n, 0)
    options, = struct.unpack_from("<i", body, at); at += 4
    for _ in range(options):
        n, = struct.unpack_from("<i", body, at); at += 4 + max(n, 0)
    parts, = struct.unpack_from("<i", body, at + 12)             # port, valid, model, then the model's parts
    return at + 16 + 4 * parts


def build(data, rules):
    m = MapFile(data)
    r = Rules(m)
    for k, rule in enumerate(rules):
        r.add(k, rule)
    r.finish()
    return m.write()


def main(argv):
    if len(argv) != 4:
        sys.exit(__doc__)
    out = build(Path(argv[1]).read_bytes(), json.loads(Path(argv[3]).read_text()))
    Path(argv[2]).write_bytes(out)
    print(f"{len(json.loads(Path(argv[3]).read_text()))} rules written")


if __name__ == "__main__":
    main(sys.argv)
