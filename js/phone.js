const title = "SYNTHBLAST";
const pad = {
    kind: "gamepad", title, modes: ["gamepad"], layout: "compact", move: "stick",
    captions: {"stick.left": "Drive / Turn"},
    buttons: [{id: "face.south", label: "Fire"}, {id: "face.east", label: "View"}]
};

function phase(screen) {
    if (!screen) return "Play";
    const {game} = screen;
    if (game.isOver()) return "Replay";
    if (!screen.ready() || game.level.hasStarted && !game.level.inPlay) return "Wait";
    return game.level.hasStarted ? "Drive" : "Start";
}

function view(action) {
    if (action === "Drive") return pad;
    if (action === "Wait") return {kind: "waiting", title, text: "Get ready…"};
    const id = action.toLowerCase();
    return {kind: "choices", title, text: "P1 · Tank", choices: [{id, label: action, event: id}]};
}

export function bind(room, {movement, trackPlayers}, {screen, play, show, end}) {
    let seat, player, action, hero, viewing;

    function release() {
        hero?.setPhone();
        hero = null;
        viewing = false;
        action = null;
    }

    function update() {
        if (!player) return;
        const next = phase(screen());
        if (action === next) return;
        release();
        action = next;
        try {
            room.view(seat, view(action));
        } catch {
            end("Controls unavailable");
        }
    }

    const players = trackPlayers(room, {
        changed(all) {
            // Never assign a replacement while P1 is away.
            seat ??= all.keys().next().value;
            const entry = all.get(seat);
            if (seat && !entry) return end("Seat expired");
            if (!all.online || entry && !entry.connected) {
                release();
                player = null;
                if (room.session.reconnect === false) return end("Room closed");
                return show(entry ? "P1 · Reconnecting · " + entry.name : "Reconnecting…");
            }
            if (!entry) return show();
            player = entry;
            show("P1 · Paired · " + player.name, true);
            update();
        }
    });
    room.on("event", ({playerId, event}) => {
        if (!player || playerId !== seat) return;
        if (event === "controller-leave") return end();
        const current = screen();
        if (action !== phase(current)) return;
        if (action === "Play" && event === "play") play();
        if (action === "Start" && event === "start") current.launch();
        if (action === "Replay" && event === "replay") current.uiCallbacks.newGame();
        update();
    });
    room.on("input", ({playerId, input, recovered}) => {
        const current = screen();
        if (!player || playerId !== seat || action !== "Drive" || phase(current) !== action) return;
        hero = current.game.hero;
        const [x, y] = movement(input);
        hero.setPhone(x, y, input.buttons[0] >= 0.5);
        const down = input.buttons[1] >= 0.5;
        if (down && !viewing && !recovered) hero.changePerspective();
        viewing = down;
    });
    return {
        update,
        close() {
            players.close();
            release();
        }
    };
}

export default function phoneControls(panel, screen, play) {
    const [qr, status, button, close] = panel.children;
    let room, controls, timer, request, playing;

    // Keep taps on this overlay out of the canvas controls.
    for (const type of ["touchstart", "touchmove", "touchend", "mousedown", "mouseup"]) {
        panel.addEventListener(type, e => e.stopPropagation());
    }
    panel.onkeydown = e => {
        if (e.code === "Space" || e.code === "Enter") e.stopPropagation();
    };

    function display(message, label, style = "open") {
        panel.className = style;
        status.textContent = message;
        qr.hidden = true;
        qr.onerror = null;
        qr.removeAttribute("src");
        button.hidden = !label;
        button.textContent = label;
        close.hidden = !style;
        close.textContent = label ? "Cancel" : "End";
    }

    function end(error) {
        request?.abort();
        clearTimeout(timer);
        controls?.close();
        controls = null;
        const old = room;
        room = null;
        if (error) display(error, "Retry");
        else display("", "Phone", "");
        old?.close();
    }

    function show(message, paired) {
        clearTimeout(timer);
        if (message) {
            if (!paired) timer = setTimeout(() => end("Connection lost"), 300000);
            return display(message, "", "paired");
        }
        timer = setTimeout(() => end("Pairing timed out"), 300000);
        const code = room.joinCode;
        display("Scan and join in your browser" + (code ? " or enter " + code + " at controller.plus" : ""), "");
        qr.onerror = () => {
            qr.hidden = true;
            if (code) status.textContent = "Enter " + code + " at controller.plus";
            else end("QR unavailable");
        };
        qr.src = "data:image/svg+xml," + encodeURIComponent(room.qrSVG);
        qr.hidden = false;
    }

    button.onclick = async () => {
        button.blur();
        if (!panel.className) {
            display("Pairing and input via controller.plus. Pair loads its current code into this page. The phone site may count usage by browser ID.", "Pair");
            return;
        }
        request = new AbortController();
        const {signal} = request;
        display("Connecting…", "");
        timer = setTimeout(() => end("Connection timed out"), 15000);
        try {
            const sdk = await import("https://controller.plus/sdk/src/relay-host.mjs");
            if (signal.aborted) return;
            const opened = await sdk.createRoom({
                game: {id: "synthblast", name: title}, maxPlayers: 1, localControllers: false,
                relay: sdk.DEFAULT_RELAY, peer: false,
                fetchImpl: (url, init) => fetch(url, {...init, signal})
            });
            if (signal.aborted) return opened.close();
            room = opened;
            room.on("error", () => {
                if (room.session.ready || room.session.reconnect === false) end("Room unavailable");
            });
            controls = bind(room, sdk, {screen, play, show, end});
        } catch {
            if (!signal.aborted) end("Cannot pair. Check your connection.");
        }
    };
    close.onclick = () => end();
    window.addEventListener("pagehide", () => end());
    return () => {
        if (!playing && screen() && panel.className === "open") end();
        playing = !!screen();
        const hidden = playing && !panel.className;
        if (panel.hidden !== hidden) panel.hidden = hidden;
        controls?.update();
    };
}
