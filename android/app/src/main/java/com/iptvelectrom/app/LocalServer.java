package com.iptvelectrom.app;

import android.util.Log;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.ByteArrayOutputStream;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URI;
import java.net.URL;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Base64;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadFactory;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.GZIPInputStream;

/**
 * Servidor HTTP local (somente loopback) que serve o WebPlayer empacotado e o
 * mesmo contrato de WebPlayer/public/api.php: config, Xtream, proxy e VeloTv.
 */
final class LocalServer {
    interface AssetSource {
        InputStream open(String path) throws IOException;
    }

    static final String APP_VERSION = "0.1.0";
    static final String SESSION_COOKIE = "iptv_session";
    private static final String HTTP_USER_AGENT = "IPTV-Electrom-Web/0.1";
    private static final int MAX_BODY_BYTES = 1024 * 1024;
    private static final int MAX_PLAYLIST_BYTES = 32 * 1024 * 1024;
    private static final int MAX_ASSET_BYTES = 32 * 1024 * 1024;
    private static final int MAX_HEADER_BYTES = 64 * 1024;
    private static final Pattern URI_ATTRIBUTE = Pattern.compile("URI=\"([^\"]+)\"");
    private static final String VOD_CDN_WARMUP_URL = "https://cdncore.shop/";
    private static final long VOD_CDN_WARMUP_COOLDOWN_MS = 120_000L;
    private static final long VOD_CDN_WARMUP_RETRY_MS = 15_000L;

    private final AssetSource assets;
    private final VeloService velo;
    private final String sessionToken;
    private final boolean tvMode;
    private final ExecutorService clients;
    private final Set<Socket> sockets = ConcurrentHashMap.newKeySet();
    private final AtomicBoolean running = new AtomicBoolean(false);
    private final AtomicBoolean vodCdnWarmUpInFlight = new AtomicBoolean(false);
    private volatile long vodCdnWarmUpAtMs;
    private volatile boolean vodCdnWarmUpHealthy;
    private volatile ServerSocket serverSocket;
    private volatile int port;
    private Thread acceptThread;

    LocalServer(AssetSource assets, VeloService velo, String sessionToken) {
        this(assets, velo, sessionToken, false);
    }

    LocalServer(AssetSource assets, VeloService velo, String sessionToken, boolean tvMode) {
        this.assets = assets;
        this.velo = velo;
        this.sessionToken = sessionToken == null || sessionToken.isEmpty() ? null : sessionToken;
        this.tvMode = tvMode;
        AtomicInteger number = new AtomicInteger();
        this.clients = Executors.newCachedThreadPool(new ThreadFactory() {
            @Override
            public Thread newThread(Runnable runnable) {
                Thread thread = new Thread(runnable, "iptv-local-" + number.incrementAndGet());
                thread.setDaemon(true);
                return thread;
            }
        });
    }

    /**
     * Em TVs o primeiro acesso ao CDN de VOD costuma gastar dezenas de segundos
     * resolvendo DNS/abrindo TLS. Um GET em segundo plano na raiz do CDN deixa a
     * rota pronta; o 404 é esperado e não importa. Só roda em modo TV.
     */
    void warmVodCdn(boolean force) {
        if (!tvMode) {
            return;
        }
        long now = System.currentTimeMillis();
        long cooldown = vodCdnWarmUpHealthy ? VOD_CDN_WARMUP_COOLDOWN_MS : VOD_CDN_WARMUP_RETRY_MS;
        if (!force && vodCdnWarmUpAtMs != 0 && now - vodCdnWarmUpAtMs < cooldown) {
            return;
        }
        if (!vodCdnWarmUpInFlight.compareAndSet(false, true)) {
            return;
        }
        vodCdnWarmUpAtMs = now;
        Thread thread = new Thread(() -> {
            Http.Response response = null;
            boolean healthy = false;
            try {
                Map<String, String> headers = new LinkedHashMap<>();
                headers.put("User-Agent", HTTP_USER_AGENT);
                headers.put("Accept", "*/*");
                response = Http.open("GET", VOD_CDN_WARMUP_URL, headers, null, 15_000, 75_000);
                InputStream body = response.body;
                byte[] buffer = new byte[4096];
                int total = 0;
                int read;
                while (total < 64 * 1024 && (read = body.read(buffer)) != -1) {
                    total += read;
                }
                healthy = true;
                Log.i("IPTVElectrom", "CDN de VOD aquecido (HTTP " + response.status + ", " + total + " bytes lidos).");
            } catch (Exception error) {
                Log.w("IPTVElectrom", "Falha ao aquecer o CDN de VOD: " + safeMessage(error));
            } finally {
                if (response != null) {
                    response.close();
                }
                vodCdnWarmUpHealthy = healthy;
                vodCdnWarmUpInFlight.set(false);
            }
        }, "iptv-vod-warmup");
        thread.setDaemon(true);
        thread.start();
    }

    int getPort() {
        return port;
    }

    int start(int preferredPort) throws IOException {
        IOException lastError = null;
        if (preferredPort > 0) {
            for (int candidate = preferredPort; candidate < preferredPort + 20; candidate++) {
                try {
                    bind(candidate);
                    return startAccepting();
                } catch (IOException error) {
                    lastError = error;
                }
            }
        }
        try {
            bind(0);
            return startAccepting();
        } catch (IOException error) {
            if (lastError != null) {
                error.addSuppressed(lastError);
            }
            throw error;
        }
    }

    private void bind(int candidate) throws IOException {
        ServerSocket socket = new ServerSocket();
        socket.setReuseAddress(true);
        socket.bind(new java.net.InetSocketAddress(InetAddress.getByName("127.0.0.1"), candidate), 128);
        this.serverSocket = socket;
        this.port = socket.getLocalPort();
    }

    private int startAccepting() {
        running.set(true);
        acceptThread = new Thread(this::acceptLoop, "iptv-local-accept");
        acceptThread.setDaemon(true);
        acceptThread.start();
        return port;
    }

    void stop() {
        running.set(false);
        ServerSocket socket = serverSocket;
        if (socket != null) {
            try {
                socket.close();
            } catch (IOException ignored) {
            }
        }
        for (Socket client : sockets) {
            try {
                client.close();
            } catch (IOException ignored) {
            }
        }
        sockets.clear();
        clients.shutdownNow();
        velo.shutdown();
    }

    private void acceptLoop() {
        while (running.get()) {
            Socket socket = null;
            try {
                socket = serverSocket.accept();
                socket.setSoTimeout(20_000);
                sockets.add(socket);
                Socket accepted = socket;
                try {
                    clients.execute(() -> handle(accepted));
                } catch (RejectedExecutionException rejected) {
                    sockets.remove(socket);
                    try {
                        socket.close();
                    } catch (IOException ignored) {
                    }
                }
            } catch (IOException error) {
                if (!running.get()) {
                    return;
                }
            }
        }
    }

    private static final class BadRequest extends Exception {
        final int status;

        BadRequest(int status, String message) {
            super(message);
            this.status = status;
        }
    }

    private static final class Request {
        String method;
        String target;
        String path;
        String rawQuery;
        Map<String, String> headers = new LinkedHashMap<>();
        Map<String, String> query = new LinkedHashMap<>();
        byte[] body = new byte[0];

        String header(String name) {
            String value = headers.get(name.toLowerCase(Locale.ROOT));
            return value == null ? "" : value;
        }
    }

    private static final class Exchange {
        final Socket socket;
        final OutputStream out;
        final Request request;
        final boolean head;
        boolean sent;

        Exchange(Socket socket, OutputStream out, Request request) {
            this.socket = socket;
            this.out = out;
            this.request = request;
            this.head = "HEAD".equals(request.method);
        }

        void writeHead(int status, Map<String, String> headers) throws IOException {
            if (sent) {
                return;
            }
            StringBuilder head = new StringBuilder();
            head.append("HTTP/1.1 ").append(status).append(' ').append(reason(status)).append("\r\n");
            for (Map.Entry<String, String> entry : headers.entrySet()) {
                String value = String.valueOf(entry.getValue()).replace("\r", "").replace("\n", "");
                head.append(entry.getKey()).append(": ").append(value).append("\r\n");
            }
            head.append("Access-Control-Allow-Origin: *\r\n");
            head.append("Access-Control-Allow-Methods: GET, POST, OPTIONS, HEAD\r\n");
            head.append("Access-Control-Allow-Headers: Content-Type, Range\r\n");
            head.append("Access-Control-Expose-Headers: Content-Length, Content-Range, Accept-Ranges\r\n");
            head.append("Connection: close\r\n");
            head.append("\r\n");
            out.write(head.toString().getBytes(StandardCharsets.ISO_8859_1));
            sent = true;
        }

        void sendJson(int status, JSONObject payload) throws IOException {
            byte[] bytes = payload.toString().getBytes(StandardCharsets.UTF_8);
            sendBytes(status, "application/json; charset=utf-8", bytes, "no-store", false);
        }

        void sendError(int status, String message) throws IOException {
            JSONObject payload = new JSONObject();
            try {
                payload.put("ok", false);
                payload.put("error", message == null ? "Erro no servidor local." : message);
            } catch (JSONException ignored) {
            }
            sendJson(status, payload);
        }

        void sendBytes(int status, String contentType, byte[] bytes, String cacheControl, boolean nosniff)
            throws IOException {
            Map<String, String> headers = new LinkedHashMap<>();
            headers.put("Content-Type", contentType);
            headers.put("Content-Length", String.valueOf(bytes.length));
            headers.put("Cache-Control", cacheControl);
            if (nosniff) {
                headers.put("X-Content-Type-Options", "nosniff");
            }
            writeHead(status, headers);
            if (!head) {
                out.write(bytes);
            }
            out.flush();
        }

        void flush() throws IOException {
            out.flush();
        }
    }

    private void handle(Socket socket) {
        Exchange exchange = null;
        try {
            InputStream input = new BufferedInputStream(socket.getInputStream(), 32768);
            OutputStream output = new BufferedOutputStream(socket.getOutputStream(), 65536);
            Request request;
            try {
                request = readRequest(input);
            } catch (BadRequest bad) {
                Request synthetic = new Request();
                synthetic.method = "GET";
                exchange = new Exchange(socket, output, synthetic);
                exchange.sendError(bad.status, bad.getMessage());
                return;
            }
            if (request == null) {
                return;
            }
            exchange = new Exchange(socket, output, request);
            socket.setSoTimeout(0);
            route(exchange, request);
            exchange.flush();
        } catch (Exception error) {
            if (exchange != null && !exchange.sent) {
                try {
                    exchange.sendError(502, safeMessage(error));
                } catch (IOException ignored) {
                }
            }
        } finally {
            sockets.remove(socket);
            try {
                socket.close();
            } catch (IOException ignored) {
            }
        }
    }

    private String safeMessage(Exception error) {
        String message = error.getMessage();
        return message == null || message.trim().isEmpty() ? "Erro interno do servidor local." : message;
    }

    private Request readRequest(InputStream input) throws IOException, BadRequest {
        ByteArrayOutputStream head = new ByteArrayOutputStream();
        int state = 0;
        int current;
        while ((current = input.read()) != -1) {
            head.write(current);
            if (head.size() > MAX_HEADER_BYTES) {
                throw new BadRequest(431, "Cabeçalhos muito grandes.");
            }
            if (current == '\r') {
                if (state == 0) {
                    state = 1;
                } else if (state == 2) {
                    state = 3;
                } else {
                    state = 0;
                }
            } else if (current == '\n') {
                if (state == 1) {
                    state = 2;
                } else if (state == 3) {
                    break;
                } else {
                    state = 0;
                }
            } else {
                state = 0;
            }
        }
        if (head.size() == 0) {
            return null;
        }
        if (state != 3) {
            throw new BadRequest(400, "Requisição HTTP inválida.");
        }

        String headText = new String(head.toByteArray(), StandardCharsets.ISO_8859_1);
        String[] lines = headText.split("\r\n", -1);
        if (lines.length == 0) {
            throw new BadRequest(400, "Requisição HTTP inválida.");
        }
        String[] requestLine = lines[0].split(" ", 3);
        if (requestLine.length < 2) {
            throw new BadRequest(400, "Linha de requisição inválida.");
        }
        Request request = new Request();
        request.method = requestLine[0].toUpperCase(Locale.ROOT);
        request.target = requestLine[1];
        for (int i = 1; i < lines.length; i++) {
            String line = lines[i];
            if (line.isEmpty()) {
                continue;
            }
            int colon = line.indexOf(':');
            if (colon <= 0) {
                continue;
            }
            String name = line.substring(0, colon).trim().toLowerCase(Locale.ROOT);
            String value = line.substring(colon + 1).trim();
            request.headers.put(name, value);
        }

        int contentLength = 0;
        String lengthHeader = request.headers.get("content-length");
        if (lengthHeader != null && !lengthHeader.isEmpty()) {
            try {
                contentLength = Integer.parseInt(lengthHeader.trim());
            } catch (NumberFormatException error) {
                throw new BadRequest(400, "Content-Length inválido.");
            }
        }
        if (contentLength < 0) {
            throw new BadRequest(400, "Content-Length inválido.");
        }
        if (contentLength > MAX_BODY_BYTES) {
            throw new BadRequest(413, "Corpo da requisição muito grande.");
        }
        if (contentLength > 0) {
            request.body = new byte[contentLength];
            int offset = 0;
            while (offset < contentLength) {
                int read = input.read(request.body, offset, contentLength - offset);
                if (read < 0) {
                    throw new BadRequest(400, "Corpo da requisição incompleto.");
                }
                offset += read;
            }
        }

        String target = request.target;
        if (target.startsWith("http://") || target.startsWith("https://")) {
            try {
                URI uri = URI.create(target);
                target = uri.getRawPath();
                if (target == null || target.isEmpty()) {
                    target = "/";
                }
                if (uri.getRawQuery() != null) {
                    target += "?" + uri.getRawQuery();
                }
            } catch (IllegalArgumentException error) {
                throw new BadRequest(400, "URL inválida.");
            }
        }
        int question = target.indexOf('?');
        String rawPath = question < 0 ? target : target.substring(0, question);
        request.rawQuery = question < 0 ? "" : target.substring(question + 1);
        request.path = decodePath(rawPath);
        parseQuery(request.rawQuery, request.query);
        return request;
    }

    private static void parseQuery(String rawQuery, Map<String, String> destination) throws BadRequest {
        if (rawQuery == null || rawQuery.isEmpty()) {
            return;
        }
        for (String pair : rawQuery.split("&", -1)) {
            if (pair.isEmpty()) {
                continue;
            }
            int equals = pair.indexOf('=');
            String rawKey = equals < 0 ? pair : pair.substring(0, equals);
            String rawValue = equals < 0 ? "" : pair.substring(equals + 1);
            String key = decodeQuery(rawKey);
            String value = decodeQuery(rawValue);
            destination.put(key, value);
        }
    }

    private static String decodeQuery(String value) throws BadRequest {
        try {
            return URLDecoder.decode(value, "UTF-8");
        } catch (Exception error) {
            throw new BadRequest(400, "Parâmetros inválidos.");
        }
    }

    private static String decodePath(String value) throws BadRequest {
        try {
            return URLDecoder.decode(value.replace("+", "%2B"), "UTF-8");
        } catch (Exception error) {
            throw new BadRequest(400, "Caminho inválido.");
        }
    }

    private static String enc(String value) {
        try {
            return URLEncoder.encode(value == null ? "" : value, "UTF-8").replace("+", "%20");
        } catch (Exception ignored) {
            return value == null ? "" : value;
        }
    }

    private void route(Exchange exchange, Request request) throws Exception {
        if ("OPTIONS".equals(request.method)) {
            exchange.writeHead(204, Collections.emptyMap());
            return;
        }
        if (request.path.equals("/api.php")) {
            if (sessionToken != null && !hasSessionCookie(request)) {
                exchange.sendError(403, "Sessão local inválida.");
                return;
            }
            handleApi(exchange, request);
            return;
        }
        if ("GET".equals(request.method) || "HEAD".equals(request.method)) {
            serveStatic(exchange, request.path);
            return;
        }
        exchange.sendError(405, "Método não permitido.");
    }

    private boolean hasSessionCookie(Request request) {
        String cookie = request.header("cookie");
        if (cookie.isEmpty()) {
            return false;
        }
        for (String part : cookie.split(";")) {
            String trimmed = part.trim();
            int equals = trimmed.indexOf('=');
            if (equals > 0
                && trimmed.substring(0, equals).equals(SESSION_COOKIE)
                && trimmed.substring(equals + 1).equals(sessionToken)) {
                return true;
            }
        }
        return false;
    }

    private void handleApi(Exchange exchange, Request request) throws Exception {
        String action = request.query.get("a");
        JSONObject body = parseBody(request);
        if (action == null || action.isEmpty()) {
            if (body != null && body.opt("a") instanceof String) {
                action = (String) body.opt("a");
            }
        }
        if (action == null || action.isEmpty()) {
            action = "config";
        }

        switch (action) {
            case "config": {
                JSONObject data = new JSONObject();
                data.put("proxyStreams", true);
                data.put("version", APP_VERSION);
                exchange.sendJson(200, envelope(data));
                break;
            }
            case "api":
                handleXtream(exchange, request, body);
                break;
            case "proxy":
                handleProxy(exchange, request);
                break;
            case "veloplay":
                handleVelo(exchange, request, body);
                break;
            default:
                exchange.sendError(404, "Ação desconhecida.");
        }
    }

    private static JSONObject envelope(JSONObject data) throws JSONException {
        JSONObject result = new JSONObject();
        result.put("ok", true);
        result.put("data", data);
        return result;
    }

    private JSONObject parseBody(Request request) {
        if (!"POST".equals(request.method) || request.body.length == 0) {
            return null;
        }
        try {
            return new JSONObject(new String(request.body, StandardCharsets.UTF_8));
        } catch (Exception ignored) {
            return null;
        }
    }

    // -----------------------------------------------------------------
    // VeloTv
    // -----------------------------------------------------------------

    private void handleVelo(Exchange exchange, Request request, JSONObject body) throws Exception {
        if (!"POST".equals(request.method)) {
            exchange.sendError(405, "Use POST para consultar o VeloTv.");
            return;
        }
        JSONObject input = body == null ? new JSONObject() : body;
        String action = input.optString("action", "");
        if (action.isEmpty()) {
            action = "live";
        }
        boolean refresh = input.optBoolean("refresh", false);
        if (action.startsWith("vod") || action.startsWith("series")) {
            warmVodCdn(false);
        }
        String id = "";
        Object idValue = input.opt("id");
        if (idValue instanceof String) {
            id = (String) idValue;
        } else if (idValue instanceof Number) {
            id = scalarNumberString(idValue);
        }

        try {
            switch (action) {
                case "live":
                    exchange.sendJson(200, envelope(velo.getLive(refresh)));
                    break;
                case "vod":
                    exchange.sendJson(200, envelope(velo.getVod(refresh)));
                    break;
                case "vod_info":
                    if (id.isEmpty()) {
                        exchange.sendError(400, "Filme não informado.");
                        return;
                    }
                    exchange.sendJson(200, envelope(velo.vodInfo(id)));
                    break;
                case "vod_url":
                    if (id.isEmpty()) {
                        exchange.sendError(400, "Filme não informado.");
                        return;
                    }
                    exchange.sendJson(200, envelope(urlData(velo.playUrl(id))));
                    break;
                case "series_info": {
                    long seriesId;
                    try {
                        seriesId = Long.parseLong(id.trim());
                    } catch (NumberFormatException error) {
                        seriesId = 0;
                    }
                    if (seriesId <= 0) {
                        exchange.sendError(400, "Série não informada.");
                        return;
                    }
                    exchange.sendJson(200, envelope(velo.seriesInfo(seriesId)));
                    break;
                }
                case "series_url":
                    if (id.isEmpty()) {
                        exchange.sendError(400, "Episódio não informado.");
                        return;
                    }
                    exchange.sendJson(200, envelope(urlData(velo.playUrl(id))));
                    break;
                default:
                    exchange.sendError(404, "Ação VeloTv desconhecida.");
            }
        } catch (Exception error) {
            if (!exchange.sent) {
                exchange.sendError(error instanceof IllegalArgumentException ? 400 : 502, safeMessage(error));
            }
        }
    }

    private static JSONObject urlData(String url) throws Exception {
        JSONObject data = new JSONObject();
        data.put("url", url);
        return data;
    }

    private static String scalarNumberString(Object value) {
        if (!(value instanceof Number)) {
            return String.valueOf(value);
        }
        double number = ((Number) value).doubleValue();
        if (!Double.isNaN(number) && number == Math.rint(number) && Math.abs(number) < 9_000_000_000_000_000.0) {
            return Long.toString((long) number);
        }
        return String.valueOf(value);
    }

    // -----------------------------------------------------------------
    // Xtream
    // -----------------------------------------------------------------

    private void handleXtream(Exchange exchange, Request request, JSONObject body) throws Exception {
        if (body == null) {
            exchange.sendError(400, "Corpo da requisição inválido.");
            return;
        }
        String server = normalizeServer(body.optString("server", ""));
        String username = body.optString("username", "").trim();
        String password = body.optString("password", "");
        String action = body.optString("action", "").trim();
        if (server == null) {
            exchange.sendError(400, "URL do servidor inválida.");
            return;
        }
        if (username.isEmpty() || password.isEmpty()) {
            exchange.sendError(400, "Informe usuário e senha.");
            return;
        }

        LinkedHashMap<String, String> query = new LinkedHashMap<>();
        query.put("username", username);
        query.put("password", password);
        if (!action.isEmpty()) {
            query.put("action", action);
        }
        JSONObject params = body.optJSONObject("params");
        if (params != null) {
            java.util.Iterator<String> keys = params.keys();
            while (keys.hasNext()) {
                String key = keys.next();
                Object raw = params.opt(key);
                if (raw == null || raw == JSONObject.NULL) {
                    continue;
                }
                if (!(raw instanceof String || raw instanceof Number || raw instanceof Boolean)) {
                    continue;
                }
                String value = raw instanceof Boolean
                    ? (((Boolean) raw) ? "1" : "0")
                    : scalarNumberStringOrString(raw);
                if (value.isEmpty()) {
                    continue;
                }
                query.put(key, value);
            }
        }

        StringBuilder url = new StringBuilder(server).append("/player_api.php?");
        boolean first = true;
        for (Map.Entry<String, String> entry : query.entrySet()) {
            if (!first) {
                url.append('&');
            }
            first = false;
            url.append(enc(entry.getKey())).append('=').append(enc(entry.getValue()));
        }

        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("Accept", "application/json, text/plain, */*");
        headers.put("User-Agent", HTTP_USER_AGENT);
        Http.Response response;
        try {
            response = Http.open("GET", url.toString(), headers, null, 15_000, 60_000);
        } catch (IOException error) {
            exchange.sendError(502, "Falha ao contactar o servidor: " + safeMessage(error));
            return;
        }
        try {
            Map<String, String> outHeaders = new LinkedHashMap<>();
            outHeaders.put("Content-Type", "application/json; charset=utf-8");
            outHeaders.put("Cache-Control", "no-store");
            outHeaders.put("X-Content-Type-Options", "nosniff");
            copyOptionalHeader(response, outHeaders, "Content-Encoding");
            exchange.writeHead(response.status, outHeaders);
            if (!exchange.head) {
                copy(response.body, exchange.out, false);
            }
            exchange.flush();
        } finally {
            response.close();
        }
    }

    private static String scalarNumberStringOrString(Object value) {
        if (value instanceof Boolean) {
            return ((Boolean) value) ? "1" : "0";
        }
        if (value instanceof String) {
            return (String) value;
        }
        if (value instanceof Number) {
            double number = ((Number) value).doubleValue();
            if (!Double.isNaN(number) && number == Math.rint(number) && Math.abs(number) < 9_000_000_000_000_000.0) {
                return Long.toString((long) number);
            }
            return String.valueOf(value);
        }
        return "";
    }

    private static String normalizeServer(String input) {
        String value = input == null ? "" : input.trim();
        if (value.isEmpty()) {
            return null;
        }
        if (!value.regionMatches(true, 0, "http://", 0, 7)
            && !value.regionMatches(true, 0, "https://", 0, 8)) {
            value = "http://" + value;
        }
        try {
            URI uri = new URI(value);
            String scheme = uri.getScheme();
            if (scheme == null) {
                return null;
            }
            scheme = scheme.toLowerCase(Locale.ROOT);
            if (!"http".equals(scheme) && !"https".equals(scheme)) {
                return null;
            }
            String host = uri.getHost();
            if (host == null || host.isEmpty()) {
                return null;
            }
            String hostPart = host.contains(":") && !host.startsWith("[") ? "[" + host + "]" : host;
            StringBuilder server = new StringBuilder(scheme).append("://").append(hostPart);
            if (uri.getPort() >= 0) {
                server.append(':').append(uri.getPort());
            }
            String path = uri.getRawPath();
            if (path != null && !path.isEmpty()) {
                while (path.endsWith("/") && path.length() > 1) {
                    path = path.substring(0, path.length() - 1);
                }
                if (!"/".equals(path)) {
                    server.append(path);
                }
            }
            return server.toString();
        } catch (Exception error) {
            return null;
        }
    }

    // -----------------------------------------------------------------
    // Proxy de mídia
    // -----------------------------------------------------------------

    private void handleProxy(Exchange exchange, Request request) throws Exception {
        if (!"GET".equals(request.method) && !"HEAD".equals(request.method)) {
            exchange.sendError(405, "Use GET para o proxy de mídia.");
            return;
        }
        String encoded = request.query.get("u");
        String url = decodeBase64Url(encoded);
        if (url.isEmpty() || !isHttpUrl(url)) {
            exchange.sendError(400, "URL de mídia inválida.");
            return;
        }
        String path = "";
        try {
            path = new URL(url).getPath().toLowerCase(Locale.ROOT);
        } catch (Exception ignored) {
        }
        if (path.endsWith(".m3u8") || path.endsWith(".m3u")) {
            proxyPlaylist(exchange, request, url);
        } else {
            proxyStream(exchange, request, url);
        }
    }

    private static String decodeBase64Url(String value) {
        if (value == null || value.isEmpty()) {
            return "";
        }
        try {
            byte[] decoded = Base64.getUrlDecoder().decode(value);
            return new String(decoded, StandardCharsets.UTF_8);
        } catch (IllegalArgumentException error) {
            return "";
        }
    }

    private static boolean isHttpUrl(String value) {
        try {
            URL url = new URL(value);
            String protocol = url.getProtocol();
            return ("http".equalsIgnoreCase(protocol) || "https".equalsIgnoreCase(protocol))
                && url.getHost() != null && !url.getHost().isEmpty();
        } catch (Exception error) {
            return false;
        }
    }

    private void proxyPlaylist(Exchange exchange, Request request, String url) throws Exception {
        String fetchUrl = withLiveCacheBuster(url);
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("Accept", "*/*");
        headers.put("User-Agent", HTTP_USER_AGENT);
        Http.Response response;
        try {
            response = Http.open("GET", fetchUrl, headers, null, 15_000, 25_000);
        } catch (IOException error) {
            exchange.sendError(502, "Falha ao abrir a playlist: " + safeMessage(error));
            return;
        }
        try {
            if (response.status >= 400) {
                exchange.sendError(502, "Servidor respondeu HTTP " + response.status + " para a playlist.");
                return;
            }
            InputStream body = decodedStream(response);
            String text = Http.readText(body, MAX_PLAYLIST_BYTES);
            String rewritten = rewritePlaylist(text, response.url);
            byte[] bytes = rewritten.getBytes(StandardCharsets.UTF_8);
            Map<String, String> outHeaders = new LinkedHashMap<>();
            outHeaders.put("Content-Type", "application/vnd.apple.mpegurl");
            outHeaders.put("Content-Length", String.valueOf(bytes.length));
            outHeaders.put("Cache-Control", "no-store");
            outHeaders.put("X-Content-Type-Options", "nosniff");
            exchange.writeHead(200, outHeaders);
            if (!exchange.head) {
                exchange.out.write(bytes);
            }
            exchange.flush();
        } finally {
            response.close();
        }
    }

    /**
     * Manifestos ao vivo costumam vir sem query string. Sem um parâmetro novo a
     * cada requisição, CDNs com cache (como o do VeloTv) devolvem a mesma janela.
     * URLs assinadas (com query) nunca são alteradas.
     */
    private static String withLiveCacheBuster(String url) {
        int fragmentAt = url.indexOf('#');
        String fragment = "";
        String withoutFragment = url;
        if (fragmentAt >= 0) {
            fragment = url.substring(fragmentAt);
            withoutFragment = url.substring(0, fragmentAt);
        }
        if (withoutFragment.indexOf('?') >= 0) {
            return url;
        }
        String token = Long.toString(System.currentTimeMillis(), 36) + "-"
            + Long.toString(System.nanoTime() & 0xffffffL, 36);
        return withoutFragment + "?_cb=" + token + fragment;
    }

    private static InputStream decodedStream(Http.Response response) throws IOException {
        String encoding = response.header("Content-Encoding");
        if (encoding != null && encoding.toLowerCase(Locale.ROOT).contains("gzip")) {
            return new GZIPInputStream(response.body);
        }
        return response.body;
    }

    private String rewritePlaylist(String body, String baseUrl) {
        if (body.startsWith("\uFEFF")) {
            body = body.substring(1);
        }
        String[] lines = body.split("\\r\\n|\\n|\\r", -1);
        List<String> result = new ArrayList<>(lines.length);
        for (String line : lines) {
            String trimmed = line.trim();
            if (trimmed.startsWith("\uFEFF")) {
                trimmed = trimmed.substring(1).trim();
            }
            if (trimmed.isEmpty()) {
                result.add("");
                continue;
            }
            if (trimmed.charAt(0) == '#') {
                Matcher matcher = URI_ATTRIBUTE.matcher(line);
                StringBuffer buffer = new StringBuffer();
                while (matcher.find()) {
                    String target = resolveUrl(matcher.group(1), baseUrl);
                    matcher.appendReplacement(buffer, Matcher.quoteReplacement("URI=\"" + proxyUrl(target) + "\""));
                }
                matcher.appendTail(buffer);
                result.add(buffer.toString());
            } else {
                result.add(proxyUrl(resolveUrl(trimmed, baseUrl)));
            }
        }
        return String.join("\n", result);
    }

    private static String proxyUrl(String target) {
        String encoded = Base64.getUrlEncoder().withoutPadding()
            .encodeToString(target.getBytes(StandardCharsets.UTF_8));
        return "api.php?a=proxy&u=" + encoded;
    }

    private static String resolveUrl(String reference, String baseUrl) {
        if (reference == null) {
            return "";
        }
        if (reference.regionMatches(true, 0, "http://", 0, 7)
            || reference.regionMatches(true, 0, "https://", 0, 8)) {
            return reference;
        }
        if (reference.regionMatches(true, 0, "data:", 0, 5)
            || reference.regionMatches(true, 0, "skd:", 0, 4)
            || reference.regionMatches(true, 0, "urn:", 0, 4)) {
            return reference;
        }
        try {
            URL base = new URL(baseUrl);
            String scheme = base.getProtocol();
            String authority = base.getAuthority();
            if (reference.startsWith("//")) {
                return scheme + ":" + reference;
            }
            if (reference.startsWith("/")) {
                return scheme + "://" + authority + collapsePath(reference);
            }
            if (reference.startsWith("?")) {
                String path = base.getPath();
                return scheme + "://" + authority + (path == null || path.isEmpty() ? "/" : path) + reference;
            }
            if (reference.startsWith("#")) {
                int hash = baseUrl.indexOf('#');
                return (hash < 0 ? baseUrl : baseUrl.substring(0, hash)) + reference;
            }
            String path = base.getPath();
            if (path == null || path.isEmpty()) {
                path = "/";
            }
            int slash = path.lastIndexOf('/');
            String directory = slash < 0 ? "/" : path.substring(0, slash + 1);
            return scheme + "://" + authority + collapsePath(directory + reference);
        } catch (Exception error) {
            return reference;
        }
    }

    private static String collapsePath(String path) {
        String query = "";
        int question = path.indexOf('?');
        if (question >= 0) {
            query = path.substring(question);
            path = path.substring(0, question);
        }
        String fragment = "";
        int hash = query.indexOf('#');
        if (hash >= 0) {
            fragment = query.substring(hash);
            query = query.substring(0, hash);
        }
        List<String> segments = new ArrayList<>();
        for (String segment : path.split("/")) {
            if (segment.isEmpty() || ".".equals(segment)) {
                continue;
            }
            if ("..".equals(segment)) {
                if (!segments.isEmpty()) {
                    segments.remove(segments.size() - 1);
                }
                continue;
            }
            segments.add(segment);
        }
        StringBuilder result = new StringBuilder("/");
        for (int i = 0; i < segments.size(); i++) {
            if (i > 0) {
                result.append('/');
            }
            result.append(segments.get(i));
        }
        return result.append(query).append(fragment).toString();
    }

    private void proxyStream(Exchange exchange, Request request, String url) throws Exception {
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("Accept", "*/*");
        headers.put("User-Agent", HTTP_USER_AGENT);
        String range = request.header("range");
        if (!range.isEmpty()) {
            headers.put("Range", range);
        }
        Http.Response response;
        try {
            response = Http.open("GET", url, headers, null, 15_000, 45_000);
        } catch (IOException error) {
            exchange.sendError(502, "Falha ao abrir a mídia: " + safeMessage(error));
            return;
        }
        try {
            String contentType = response.header("Content-Type");
            if (contentType == null || contentType.isEmpty()
                || contentType.toLowerCase(Locale.ROOT).contains("text/html")) {
                contentType = "application/octet-stream";
            }
            Map<String, String> outHeaders = new LinkedHashMap<>();
            outHeaders.put("Content-Type", contentType);
            outHeaders.put("Cache-Control", "no-store");
            outHeaders.put("X-Accel-Buffering", "no");
            copyOptionalHeader(response, outHeaders, "Content-Range");
            copyOptionalHeader(response, outHeaders, "Accept-Ranges");
            copyOptionalHeader(response, outHeaders, "Content-Length");
            copyOptionalHeader(response, outHeaders, "Content-Encoding");
            exchange.writeHead(response.status, outHeaders);
            if (!exchange.head) {
                copy(response.body, exchange.out, true);
                exchange.flush();
            }
        } finally {
            response.close();
        }
    }

    private static void copyOptionalHeader(Http.Response response, Map<String, String> destination, String name) {
        String value = response.header(name);
        if (value != null && !value.isEmpty()) {
            destination.put(name, value);
        }
    }

    private static void copy(InputStream input, OutputStream output, boolean flush) throws IOException {
        byte[] buffer = new byte[65536];
        int read;
        while ((read = input.read(buffer)) != -1) {
            if (read == 0) {
                continue;
            }
            output.write(buffer, 0, read);
            if (flush) {
                output.flush();
            }
        }
    }

    // -----------------------------------------------------------------
    // Arquivos estáticos do WebPlayer
    // -----------------------------------------------------------------

    private void serveStatic(Exchange exchange, String path) throws Exception {
        if (path.startsWith("/api.php")) {
            exchange.sendError(404, "Arquivo não encontrado.");
            return;
        }
        if (path.indexOf('\0') >= 0 || path.indexOf('\\') >= 0) {
            exchange.sendError(400, "Caminho inválido.");
            return;
        }
        String[] rawSegments = path.split("/");
        List<String> segments = new ArrayList<>();
        for (String segment : rawSegments) {
            if (segment.isEmpty() || ".".equals(segment)) {
                continue;
            }
            if ("..".equals(segment)) {
                exchange.sendError(400, "Caminho inválido.");
                return;
            }
            segments.add(segment);
        }
        String assetPath = segments.isEmpty() ? "index.html" : String.join("/", segments);
        if (assetPath.toLowerCase(Locale.ROOT).endsWith(".php")) {
            exchange.sendError(404, "Arquivo não encontrado.");
            return;
        }

        InputStream input;
        try {
            input = assets.open(assetPath);
        } catch (FileNotFoundException error) {
            exchange.sendError(404, "Arquivo não encontrado.");
            return;
        } catch (Exception error) {
            exchange.sendError(404, "Arquivo não encontrado.");
            return;
        }
        byte[] bytes;
        try (InputStream opened = input) {
            bytes = readAll(opened, MAX_ASSET_BYTES);
        } catch (IOException error) {
            exchange.sendError(404, "Arquivo não encontrado.");
            return;
        }

        String cacheControl;
        if (assetPath.startsWith("assets/")) {
            cacheControl = "public, max-age=31536000, immutable";
        } else if (assetPath.endsWith(".html")) {
            cacheControl = "no-store";
        } else {
            cacheControl = "no-cache";
        }
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("Content-Type", contentType(assetPath));
        headers.put("Content-Length", String.valueOf(bytes.length));
        headers.put("Cache-Control", cacheControl);
        headers.put("X-Content-Type-Options", "nosniff");
        exchange.writeHead(200, headers);
        if (!exchange.head) {
            exchange.out.write(bytes);
        }
        exchange.flush();
    }

    private static byte[] readAll(InputStream input, int maxBytes) throws IOException {
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        byte[] buffer = new byte[65536];
        int total = 0;
        int read;
        while ((read = input.read(buffer)) != -1) {
            total += read;
            if (total > maxBytes) {
                throw new IOException("Arquivo muito grande.");
            }
            output.write(buffer, 0, read);
        }
        return output.toByteArray();
    }

    private static String contentType(String path) {
        String lower = path.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".html")) return "text/html; charset=utf-8";
        if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "text/javascript; charset=utf-8";
        if (lower.endsWith(".css")) return "text/css; charset=utf-8";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".ico")) return "image/x-icon";
        if (lower.endsWith(".json")) return "application/json; charset=utf-8";
        if (lower.endsWith(".woff2")) return "font/woff2";
        if (lower.endsWith(".woff")) return "font/woff";
        if (lower.endsWith(".txt")) return "text/plain; charset=utf-8";
        return "application/octet-stream";
    }

    private static String reason(int status) {
        switch (status) {
            case 200: return "OK";
            case 201: return "Created";
            case 204: return "No Content";
            case 206: return "Partial Content";
            case 301: return "Moved Permanently";
            case 302: return "Found";
            case 303: return "See Other";
            case 307: return "Temporary Redirect";
            case 308: return "Permanent Redirect";
            case 400: return "Bad Request";
            case 401: return "Unauthorized";
            case 403: return "Forbidden";
            case 404: return "Not Found";
            case 405: return "Method Not Allowed";
            case 413: return "Payload Too Large";
            case 416: return "Range Not Satisfiable";
            case 431: return "Request Header Fields Too Large";
            case 500: return "Internal Server Error";
            case 502: return "Bad Gateway";
            default: return "Status";
        }
    }
}
