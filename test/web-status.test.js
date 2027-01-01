process.env.ENABLE_WEB = "1";

const test = require("node:test");
const assert = require("node:assert");
const dns = require("node:dns").promises;
const http = require("node:http");
const net = require("node:net");
const web = require("../web.js");

async function site(t, answer) {
    const server = net.createServer(socket => {
        socket.on("error", () => {});
        socket.once("data", data => socket.end(answer(String(data))));
    });
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    t.after(() => server.close());
    const { port } = server.address();
    const request = http.request;
    t.mock.method(dns, "lookup", async () => [{ address: "93.184.216.34", family: 4 }]);
    t.mock.method(http, "request", (url, options, callback) => request({
        host: "127.0.0.1", port, path: url.pathname, method: options.method, headers: options.headers, signal: options.signal
    }, callback));
}

async function ask(text) {
    const sent = [];
    const sock = { sendMessage: async (jid, content) => { sent.push(content.text); return { key: { id: "x" } }; } };
    const msg = { key: { remoteJid: "1@s.whatsapp.net", id: "1" }, message: { conversation: text } };
    await web.handleCommand(sock, msg, { text, chatId: "1@s.whatsapp.net", senderJid: "1@s.whatsapp.net", isGroup: false, trusted: true, groupAdmin: false, commandPrefix: "!" });
    return sent.join("\n");
}

for (const status of [999, 600, 199]) {
    test(`a site that answers ${status} gets a normal reply instead of a crash`, async t => {
        await site(t, () => `HTTP/1.1 ${status} Odd\r\nContent-Length: 2\r\n\r\nhi`);
        const said = await ask("!isup http://example.com/");
        assert.match(said, status === 199 ? /looks down from here|answered 199/ : new RegExp(`That site answered ${status}\\.`));
    });
}

test("a normal answer still works", async t => {
    await site(t, () => "HTTP/1.1 200 OK\r\nContent-Length: 0\r\n\r\n");
    assert.match(await ask("!isup http://example.com/"), /is up\. It answered 200/);
});
