#!/bin/bash
# light copies of everything -> ../../app/models (in the app itself: ../../models) (from the full files beside it). bash all.sh [muse|room|creatures|props]
O=../大きいモデル; M=../../app/models; [ -d $M ] || M=../../models; mkdir -p $M/props $M/creatures; q='prune:\|quantize:\|reorder:'
P() { node pack2.mjs "$@" 2>&1 | grep -v "$q"; }
FIRST='^(idle|idle_.*|chair_idle|sofa_idle|bed_idle|bed_sleep|floor_idle|sleep|walk|walk_happy|turn_L|turn_R|look_around|wave)$'
muse() { P $O/muse.glb $M/muse.glb "{\"clips\":\"$FIRST\",\"mesh\":\"^fur\$\",\"meshNot\":1,\"err\":0.0004,\"skip\":\"face\",\"pos\":15,\"vol\":\"scene\",\"nq\":58}" & P $O/muse.glb $M/muse_fur.glb '{"clips":"^$","mesh":"^fur$","pos":13,"vol":"scene"}' & P $O/muse.glb $M/muse_moves.glb "{\"clips\":\"$FIRST\",\"not\":1,\"drop\":1}" & wait; }
room() { P $O/room_all.glb $M/room_all.glb '{"err":0.0018,"wn":0.25,"sizes":{"room_floor":1536,"sea_atlas":1536},"qs":{"room_wear":55},"q":82}'; }
creatures() { for k in jellyfish crab hermit_crab starfish; do P $O/creatures/$k.glb $M/creatures/$k.glb '{"err":0.0004,"noTex":"fuzz"}' & done; wait; for k in seahorse garden_eel fish; do P $O/creatures/$k.glb $M/creatures/$k.glb '{"err":0.0004,"noTex":"fuzz"}' & done; wait; }
props() { ls $O/props/*.glb | xargs -P 4 -I{} sh -c 'node pack2.mjs {} '$M'/props/$(basename {}) "{\"err\":0.0005,\"q\":84}" 2>&1 | grep -v "prune:\|quantize:\|reorder:"'; }
for w in ${@:-muse room creatures props}; do $w; done
