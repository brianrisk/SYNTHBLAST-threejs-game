import test from "node:test";
import assert from "node:assert/strict";
import {EventEmitter} from "node:events";
import Hero from "../js/classes/Hero.js";
import {bind} from "../js/phone.js";

test("phone release and local release are independent", () => {
    const h = new Hero(0, 0);
    h.setPhone(-1, -1, true);
    h.turnRight();
    h.startShooting();
    h.setPhone();
    assert.ok(h.turnSpeed < 0 && !h.speed && h.isShooting);
    h.setPhone(-1, 1, true);
    h.stopTurning();
    h.stopShooting();
    assert.ok(h.turnSpeed > 0 && h.speed < 0 && h.isShooting);
});

test("only the reserved seat drives, including after host recovery", () => {
    const room = new EventEmitter();
    room.session = {reconnect: true};
    const players = new Map([["one", {connected: true}]]);
    players.online = true;
    const sdk = {
        movement: input => input.axes,
        trackPlayers(room, {changed}) {
            room.on("state", () => changed(players));
            return players;
        }
    };
    const hero = new Hero(0, 0);
    const level = {hasStarted: true, inPlay: false};
    const game = {hero, level, isOver: () => false};
    let ended = false;
    room.view = () => {};
    const controls = bind(room, sdk, {
        screen: () => ({game, ready: () => true}),
        show() {}, end() { ended = true; }
    });
    room.emit("state");
    const input = {axes: [1, -1], buttons: [1, 1]};
    const send = (playerId, recovered) => room.emit("input", {playerId, input, recovered});
    send("one");
    assert.ok(!hero.speed);
    level.inPlay = true;
    controls.update();
    send("one");
    send("one");
    assert.ok(hero.isShooting && !hero.isFirstPerson);
    players.online = false;
    room.emit("state");
    send("one");
    assert.ok(!hero.isShooting && !hero.turnSpeed);
    players.online = true;
    room.emit("state");
    send("two");
    assert.ok(!hero.speed);
    send("one", true);
    assert.ok(hero.speed && !hero.isFirstPerson);
    players.delete("one");
    room.emit("state");
    assert.ok(ended);
});
