-- Seed a block-mode Game API regression suite for the Verdant owner account.
-- Never overwrite an existing script with the same id or name.
do $$
declare owner_id constant uuid := 'b2988512-c92e-4cd2-816c-c97973f780f3';
begin
  if not exists (select 1 from auth.users where id = owner_id and lower(email) = 'nam.lhn.68cntt@ntu.edu.vn') then
    raise exception 'VERDANT owner account UUID/email mismatch; refusing to seed test script.';
  end if;
  if not exists (select 1 from public.player_scripts where user_id = owner_id and (id = 'game-api-test-suite' or name = 'game_api_test_suite')) then
    insert into public.player_scripts (user_id,id,name,source,x,y,width,height,minimized,z_index)
    values (owner_id,'game-api-test-suite','game_api_test_suite',$verdant_source$# verdant-blocks:[{"kind":"code","name":"","args":"# Verdant Game API Test Suite\n# Read-only checks run by default. Set RUN_MUTATING_TESTS = True to alter the farm.\nRUN_MUTATING_TESTS = False","children":[]},{"kind":"call","name":"print","args":"\"=== VERDANT API TEST SUITE ===\"","children":[]},{"kind":"call","name":"print","args":"\"World size:\", get_world_size()","children":[]},{"kind":"call","name":"print","args":"\"Position:\", get_pos_x(), get_pos_y()","children":[]},{"kind":"call","name":"print","args":"\"Entity / ground:\", get_entity_type(), get_ground_type()","children":[]},{"kind":"call","name":"print","args":"\"Can harvest:\", can_harvest()","children":[]},{"kind":"call","name":"print","args":"\"Water level:\", get_water()","children":[]},{"kind":"call","name":"print","args":"\"Measure current tile:\", measure()","children":[]},{"kind":"call","name":"print","args":"\"Hay inventory:\", num_items(Items.Hay)","children":[]},{"kind":"call","name":"print","args":"\"Carrot cost:\", get_cost(Entities.Carrot)","children":[]},{"kind":"call","name":"print","args":"\"Ticks / time:\", get_tick_count(), get_time()","children":[]},{"kind":"call","name":"print","args":"\"Drone capacity:\", num_drones(), max_drones()","children":[]},{"kind":"for","name":"","args":"direction in [North, East, South, West]","children":[{"kind":"call","name":"print","args":"\"Movement probe\", direction, can_move(direction)","children":[]}]},{"kind":"function","name":"","args":"drone_probe()","children":[{"kind":"code","name":"","args":"return (get_pos_x(), get_pos_y())","children":[]}]},{"kind":"if","name":"","args":"RUN_MUTATING_TESTS and num_unlocked(Unlocks.Megafarm)","children":[{"kind":"code","name":"","args":"worker = spawn_drone(drone_probe)\nif worker is not None:\n    print(\"Spawned drone\", worker)\n    print(\"Drone X / Y / position:\", get_drone_pos_x(worker), get_drone_pos_y(worker), get_drone_position(worker))\n    print(\"Drone finished:\", has_finished(worker))\n    print(\"Drone result / wait:\", wait_for(worker))","children":[]}]},{"kind":"if","name":"","args":"RUN_MUTATING_TESTS","children":[{"kind":"code","name":"","args":"# The following section changes the farm and is disabled by default.\nchange_hat(Hats.Straw_Hat)\nif can_move(North):\n    move(North)\nif can_harvest():\n    harvest()\ntill()\npuddle()\ntill()\nplant(Entities.Carrot)\nif num_items(Items.Water) > 0:\n    use_item(Items.Water)\nif num_items(Items.Fertilizer) > 0:\n    use_item(Items.Fertilizer)\nplant(Entities.Bush)\nif num_unlocked(Unlocks.Mazes):\n    use_item(Items.Weird_Substance, 2)\nscarecrow()\nswap(East)\nif num_unlocked(Unlocks.Dinosaurs):\n    change_hat(Hats.Dinosaur_Hat)\n    change_hat(Hats.Straw_Hat)\n# clear() resets plots, buildings, maze, drone position and clocks.\nclear()","children":[]}]}]
# Verdant Game API Test Suite
# Read-only checks run by default. Set RUN_MUTATING_TESTS = True to alter the farm.
RUN_MUTATING_TESTS = False
print("=== VERDANT API TEST SUITE ===")
print("World size:", get_world_size())
print("Position:", get_pos_x(), get_pos_y())
print("Entity / ground:", get_entity_type(), get_ground_type())
print("Can harvest:", can_harvest())
print("Water level:", get_water())
print("Measure current tile:", measure())
print("Hay inventory:", num_items(Items.Hay))
print("Carrot cost:", get_cost(Entities.Carrot))
print("Ticks / time:", get_tick_count(), get_time())
print("Drone capacity:", num_drones(), max_drones())
for direction in [North, East, South, West]:
 
 
 
 
p
r
i
n
t
(
"
M
o
v
e
m
e
n
t
 
p
r
o
b
e
"
,
 
d
i
r
e
c
t
i
o
n
,
 
c
a
n
_
m
o
v
e
(
d
i
r
e
c
t
i
o
n
)
)
def drone_probe():
 
 
 
 
r
e
t
u
r
n
 
(
g
e
t
_
p
o
s
_
x
(
)
,
 
g
e
t
_
p
o
s
_
y
(
)
)
if RUN_MUTATING_TESTS and num_unlocked(Unlocks.Megafarm):
 
 
 
 
w
o
r
k
e
r
 
=
 
s
p
a
w
n
_
d
r
o
n
e
(
d
r
o
n
e
_
p
r
o
b
e
)


 
 
 
 
i
f
 
w
o
r
k
e
r
 
i
s
 
n
o
t
 
N
o
n
e
:


 
 
 
 
 
 
 
 
p
r
i
n
t
(
"
S
p
a
w
n
e
d
 
d
r
o
n
e
"
,
 
w
o
r
k
e
r
)


 
 
 
 
 
 
 
 
p
r
i
n
t
(
"
D
r
o
n
e
 
X
 
/
 
Y
 
/
 
p
o
s
i
t
i
o
n
:
"
,
 
g
e
t
_
d
r
o
n
e
_
p
o
s
_
x
(
w
o
r
k
e
r
)
,
 
g
e
t
_
d
r
o
n
e
_
p
o
s
_
y
(
w
o
r
k
e
r
)
,
 
g
e
t
_
d
r
o
n
e
_
p
o
s
i
t
i
o
n
(
w
o
r
k
e
r
)
)


 
 
 
 
 
 
 
 
p
r
i
n
t
(
"
D
r
o
n
e
 
f
i
n
i
s
h
e
d
:
"
,
 
h
a
s
_
f
i
n
i
s
h
e
d
(
w
o
r
k
e
r
)
)


 
 
 
 
 
 
 
 
p
r
i
n
t
(
"
D
r
o
n
e
 
r
e
s
u
l
t
 
/
 
w
a
i
t
:
"
,
 
w
a
i
t
_
f
o
r
(
w
o
r
k
e
r
)
)
if RUN_MUTATING_TESTS:
 
 
 
 
#
 
T
h
e
 
f
o
l
l
o
w
i
n
g
 
s
e
c
t
i
o
n
 
c
h
a
n
g
e
s
 
t
h
e
 
f
a
r
m
 
a
n
d
 
i
s
 
d
i
s
a
b
l
e
d
 
b
y
 
d
e
f
a
u
l
t
.


 
 
 
 
c
h
a
n
g
e
_
h
a
t
(
H
a
t
s
.
S
t
r
a
w
_
H
a
t
)


 
 
 
 
i
f
 
c
a
n
_
m
o
v
e
(
N
o
r
t
h
)
:


 
 
 
 
 
 
 
 
m
o
v
e
(
N
o
r
t
h
)


 
 
 
 
i
f
 
c
a
n
_
h
a
r
v
e
s
t
(
)
:


 
 
 
 
 
 
 
 
h
a
r
v
e
s
t
(
)


 
 
 
 
t
i
l
l
(
)


 
 
 
 
p
u
d
d
l
e
(
)


 
 
 
 
t
i
l
l
(
)


 
 
 
 
p
l
a
n
t
(
E
n
t
i
t
i
e
s
.
C
a
r
r
o
t
)


 
 
 
 
i
f
 
n
u
m
_
i
t
e
m
s
(
I
t
e
m
s
.
W
a
t
e
r
)
 
>
 
0
:


 
 
 
 
 
 
 
 
u
s
e
_
i
t
e
m
(
I
t
e
m
s
.
W
a
t
e
r
)


 
 
 
 
i
f
 
n
u
m
_
i
t
e
m
s
(
I
t
e
m
s
.
F
e
r
t
i
l
i
z
e
r
)
 
>
 
0
:


 
 
 
 
 
 
 
 
u
s
e
_
i
t
e
m
(
I
t
e
m
s
.
F
e
r
t
i
l
i
z
e
r
)


 
 
 
 
p
l
a
n
t
(
E
n
t
i
t
i
e
s
.
B
u
s
h
)


 
 
 
 
i
f
 
n
u
m
_
u
n
l
o
c
k
e
d
(
U
n
l
o
c
k
s
.
M
a
z
e
s
)
:


 
 
 
 
 
 
 
 
u
s
e
_
i
t
e
m
(
I
t
e
m
s
.
W
e
i
r
d
_
S
u
b
s
t
a
n
c
e
,
 
2
)


 
 
 
 
s
c
a
r
e
c
r
o
w
(
)


 
 
 
 
s
w
a
p
(
E
a
s
t
)


 
 
 
 
i
f
 
n
u
m
_
u
n
l
o
c
k
e
d
(
U
n
l
o
c
k
s
.
D
i
n
o
s
a
u
r
s
)
:


 
 
 
 
 
 
 
 
c
h
a
n
g
e
_
h
a
t
(
H
a
t
s
.
D
i
n
o
s
a
u
r
_
H
a
t
)


 
 
 
 
 
 
 
 
c
h
a
n
g
e
_
h
a
t
(
H
a
t
s
.
S
t
r
a
w
_
H
a
t
)


 
 
 
 
#
 
c
l
e
a
r
(
)
 
r
e
s
e
t
s
 
p
l
o
t
s
,
 
b
u
i
l
d
i
n
g
s
,
 
m
a
z
e
,
 
d
r
o
n
e
 
p
o
s
i
t
i
o
n
 
a
n
d
 
c
l
o
c
k
s
.


 
 
 
 
c
l
e
a
r
(
)$verdant_source$,64,80,820,1080,false,
      coalesce((select max(z_index) + 1 from public.player_scripts where user_id = owner_id),1));
  end if;
end $$;
