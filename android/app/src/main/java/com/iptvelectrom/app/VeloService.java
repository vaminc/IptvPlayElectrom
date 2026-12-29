package com.iptvelectrom.app;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Cliente VeloTv do app Android: registro de aparelho convidado, login JWT,
 * catálogos normalizados e escolha do HLS. Espelha WebPlayer/public/veloplay.php.
 */
final class VeloService {
    static final String HOST = "https://fastcdn.bond";
    static final String APP_KEY = "H47eqVxPJfyFJCdd";
    static final String USER_AGENT = "okhttp/3.12.12";
    static final String MEDIA_USER_AGENT = "IPTV-Electrom-Web/0.1";
    static final long CACHE_TTL_MS = 5L * 60L * 1000L;
    static final String UNCATEGORIZED_ID = "__none";
    static final int VOD_ITEMS_PER_CATEGORY = 500;
    private static final int TIMEOUT_MS = 25_000;
    private static final int CONNECT_TIMEOUT_MS = 10_000;
    private static final int MAX_RESPONSE_BYTES = 32 * 1024 * 1024;
    private static final String[] QUALITY_ORDER = {
        "hd", "720p", "hd+", "1080p", "uhd", "4k", "360p", "480p", "sd"
    };
    private static final Pattern SEASON_TITLE = Pattern.compile(
        "^(.*?)(?:\\s*[-\u2013\u2014]\\s*)?(?:Temp(?:orada)?\\.?\\s*(\\d+))\\s*$",
        Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE
    );
    private static final Pattern SERIES_STATUS = Pattern.compile(
        "^S(\\d+)-", Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE
    );

    static final class VeloHttpException extends Exception {
        final int status;

        VeloHttpException(String message, int status) {
            super(message);
            this.status = status;
        }
    }

    private static final class CachedCatalog {
        final JSONObject data;
        final long savedAt;

        CachedCatalog(JSONObject data, long savedAt) {
            this.data = data;
            this.savedAt = savedAt;
        }
    }

    private static final class Category {
        final String id;
        final String name;

        Category(String id, String name) {
            this.id = id;
            this.name = name;
        }
    }

    private static final class AssetEntry {
        final JSONObject asset;
        final List<String> categoryIds = new ArrayList<>();

        AssetEntry(JSONObject asset) {
            this.asset = asset;
        }
    }

    private static final class SeasonEntry {
        final String id;
        final int season;
        final String poster;

        SeasonEntry(String id, int season, String poster) {
            this.id = id;
            this.season = season;
            this.poster = poster;
        }
    }

    private static final class SeriesGroup {
        final String name;
        double rating = 0.0;
        final List<SeasonEntry> seasons = new ArrayList<>();
        final List<String> categoryIds = new ArrayList<>();

        SeriesGroup(String name) {
            this.name = name;
        }
    }

    private static final class EpisodeEntry {
        final JSONObject data;
        final int season;
        final int episode;

        EpisodeEntry(JSONObject data, int season, int episode) {
            this.data = data;
            this.season = season;
            this.episode = episode;
        }
    }

    private final File cacheDir;
    private final ExecutorService pool;
    private final SecureRandom random = new SecureRandom();
    private final Object tokenLock = new Object();
    private final Object liveLock = new Object();
    private final Object vodLock = new Object();
    private volatile String token;
    private volatile CachedCatalog liveCache;
    private volatile CachedCatalog vodCache;

    VeloService(File cacheDir) {
        this.cacheDir = cacheDir;
        this.pool = Executors.newFixedThreadPool(8, runnable -> {
            Thread thread = new Thread(runnable, "veloplay-http");
            thread.setDaemon(true);
            return thread;
        });
    }

    void shutdown() {
        pool.shutdownNow();
    }

    // -----------------------------------------------------------------
    // Catálogos públicos
    // -----------------------------------------------------------------

    JSONObject getLive(boolean refresh) throws Exception {
        return live(refresh);
    }

    JSONObject getVod(boolean refresh) throws Exception {
        JSONObject full = vod(refresh);
        JSONObject data = new JSONObject();
        data.put("vodCategories", full.optJSONArray("vodCategories"));
        data.put("vodStreams", full.optJSONArray("vodStreams"));
        data.put("seriesCategories", full.optJSONArray("seriesCategories"));
        data.put("series", full.optJSONArray("series"));
        return data;
    }

    JSONObject vodInfo(String id) throws Exception {
        String clean = id == null ? "" : id.trim();
        if (clean.isEmpty()) {
            throw new IllegalArgumentException("Filme do VeloTv não informado.");
        }
        ensureToken(null);
        JSONObject response = getWithRetry("/velo/mob/mar/v1/asset/" + enc(clean) + "/detail");
        JSONObject asset = response.optJSONObject("asset");
        if (asset == null) {
            throw new IllegalStateException("Filme do VeloTv não encontrado.");
        }
        return mapVodDetails(asset, clean);
    }

    JSONObject seriesInfo(long seriesId) throws Exception {
        JSONObject catalog = vod(false);
        JSONArray groups = catalog.optJSONArray("seriesSeasons");
        JSONObject group = null;
        if (groups != null) {
            for (int i = 0; i < groups.length(); i++) {
                JSONObject candidate = groups.optJSONObject(i);
                if (candidate != null && candidate.optLong("series_id", -1) == seriesId) {
                    group = candidate;
                    break;
                }
            }
        }
        if (group == null) {
            throw new IllegalStateException("Série do VeloTv não encontrada.");
        }

        ensureToken(null);
        JSONArray seasonArray = group.optJSONArray("seasons");
        List<JSONObject> seasonRows = new ArrayList<>();
        List<String> seasonPaths = new ArrayList<>();
        if (seasonArray != null) {
            for (int i = 0; i < seasonArray.length(); i++) {
                JSONObject season = seasonArray.optJSONObject(i);
                if (season == null) {
                    continue;
                }
                seasonRows.add(season);
                seasonPaths.add("/velo/mob/mar/v1/asset/" + enc(season.optString("id")) + "/detail");
            }
        }

        Map<String, JSONObject> seasonResponses = getMany(seasonPaths);
        JSONObject primary = null;
        List<JSONObject> mappedSeasons = new ArrayList<>();
        List<EpisodeEntry> episodes = new ArrayList<>();
        for (int i = 0; i < seasonRows.size(); i++) {
            JSONObject season = seasonRows.get(i);
            int seasonNumber = season.optInt("season", 1);
            JSONObject response = seasonResponses.get(seasonPaths.get(i));
            JSONObject asset = response == null ? null : response.optJSONObject("asset");
            if (primary == null && asset != null) {
                primary = asset;
            }

            JSONArray items = new JSONArray();
            int total = -1;
            if (asset != null) {
                JSONObject children = asset.optJSONObject("children");
                if (children != null) {
                    JSONArray childItems = children.optJSONArray("items");
                    if (childItems != null) {
                        items = childItems;
                    }
                    if (children.has("total") && !children.isNull("total")) {
                        total = children.optInt("total", -1);
                    }
                }
            }
            if (total < 0) {
                total = items.length();
            }

            JSONObject seasonRow = new JSONObject();
            seasonRow.put("season_number", seasonNumber);
            seasonRow.put("name", "Temporada " + seasonNumber);
            seasonRow.put("cover", season.optString("poster", ""));
            seasonRow.put("episode_count", total);
            mappedSeasons.add(seasonRow);

            for (int index = 0; index < items.length(); index++) {
                JSONObject child = items.optJSONObject(index);
                if (child == null) {
                    continue;
                }
                String childId = stringValue(child, "_id");
                if (childId.isEmpty()) {
                    continue;
                }
                int episodeNumber = child.has("seq") && !child.isNull("seq")
                    ? child.optInt("seq", index + 1)
                    : index + 1;
                if (episodeNumber <= 0) {
                    episodeNumber = index + 1;
                }
                String title = scalarString(child.opt("title")).trim();
                if (title.isEmpty()) {
                    title = "Episódio " + episodeNumber;
                }
                JSONObject episode = new JSONObject();
                episode.put("id", childId);
                episode.put("episode_num", episodeNumber);
                episode.put("season", seasonNumber);
                episode.put("title", title);
                episode.put("container_extension", "m3u8");
                episode.put("plot", "");
                episode.put("image", "");
                episode.put("duration", "");
                episodes.add(new EpisodeEntry(episode, seasonNumber, episodeNumber));
            }
        }

        episodes.sort(Comparator.comparingInt((EpisodeEntry entry) -> entry.season)
            .thenComparingInt(entry -> entry.episode));
        JSONArray episodeArray = new JSONArray();
        for (EpisodeEntry entry : episodes) {
            episodeArray.put(entry.data);
        }

        JSONObject primaryAsset = primary == null ? new JSONObject() : primary;
        String cover = imageUrl(primaryAsset, "poster");
        if (cover.isEmpty() && !seasonRows.isEmpty()) {
            cover = seasonRows.get(0).optString("poster", "");
        }
        String rating;
        if (primaryAsset != null && primaryAsset.has("score") && !primaryAsset.isNull("score")) {
            rating = scalarString(primaryAsset.opt("score"));
        } else {
            double groupRating = group.optDouble("rating", 0.0);
            rating = groupRating > 0 ? numberText(groupRating) : "";
        }

        JSONArray mappedSeasonArray = new JSONArray();
        for (JSONObject seasonRow : mappedSeasons) {
            mappedSeasonArray.put(seasonRow);
        }

        JSONObject result = new JSONObject();
        result.put("name", group.optString("name", ""));
        result.put("cover", cover);
        result.put("plot", scalarString(primaryAsset.opt("description")));
        result.put("cast", String.join(", ", peopleNames(primaryAsset.optJSONArray("actors"))));
        result.put("director", String.join(", ", peopleNames(primaryAsset.optJSONArray("directors"))));
        result.put("genre", tagsText(primaryAsset.opt("tags")));
        result.put("release_date", scalarString(primaryAsset.opt("release_at")));
        result.put("rating", rating);
        result.put("seasons", mappedSeasonArray);
        result.put("episodes", episodeArray);
        return result;
    }

    String playUrl(String id) throws Exception {
        String clean = id == null ? "" : id.trim();
        if (clean.isEmpty()) {
            throw new IllegalArgumentException("Conteúdo do VeloTv não informado.");
        }
        ensureToken(null);
        JSONObject response = getWithRetry("/velo/mob/mar/v1/asset/" + enc(clean) + "/playinfo");
        JSONObject info = response.optJSONObject("info");
        String url = pickPlayUrl(info == null ? null : info.optJSONArray("play"));
        if (url.isEmpty()) {
            throw new IllegalStateException("Conteúdo do VeloTv sem stream disponível.");
        }
        return url;
    }

    // -----------------------------------------------------------------
    // Cache dos catálogos (memória + arquivo, como no PHP)
    // -----------------------------------------------------------------

    private JSONObject live(boolean refresh) throws Exception {
        synchronized (liveLock) {
            long now = System.currentTimeMillis();
            CachedCatalog current = liveCache;
            if (!refresh && current != null && now - current.savedAt < CACHE_TTL_MS) {
                return current.data;
            }
            if (!refresh) {
                CachedCatalog disk = readCatalog("live");
                if (disk != null) {
                    liveCache = disk;
                    if (now - disk.savedAt < CACHE_TTL_MS) {
                        return disk.data;
                    }
                    current = disk;
                }
            }
            try {
                JSONObject built = buildLiveCatalog();
                writeCatalog("live", built);
                liveCache = new CachedCatalog(built, System.currentTimeMillis());
                return built;
            } catch (Exception error) {
                CachedCatalog stale = current != null ? current : readCatalog("live");
                if (stale != null) {
                    liveCache = stale;
                    return stale.data;
                }
                throw error;
            }
        }
    }

    private JSONObject vod(boolean refresh) throws Exception {
        synchronized (vodLock) {
            long now = System.currentTimeMillis();
            CachedCatalog current = vodCache;
            if (!refresh && current != null && now - current.savedAt < CACHE_TTL_MS) {
                return current.data;
            }
            if (!refresh) {
                CachedCatalog disk = readCatalog("vod");
                if (disk != null) {
                    vodCache = disk;
                    if (now - disk.savedAt < CACHE_TTL_MS) {
                        return disk.data;
                    }
                    current = disk;
                }
            }
            try {
                JSONObject built = buildVodCatalog();
                writeCatalog("vod", built);
                vodCache = new CachedCatalog(built, System.currentTimeMillis());
                return built;
            } catch (Exception error) {
                CachedCatalog stale = current != null ? current : readCatalog("vod");
                if (stale != null) {
                    vodCache = stale;
                    return stale.data;
                }
                throw error;
            }
        }
    }

    private File cacheFile(String kind) {
        if (cacheDir == null) {
            return null;
        }
        return new File(cacheDir, "veloplay-" + kind + ".json");
    }

    private CachedCatalog readCatalog(String kind) {
        File file = cacheFile(kind);
        if (file == null || !file.isFile()) {
            return null;
        }
        try (FileInputStream input = new FileInputStream(file)) {
            String raw = Http.readText(input, MAX_RESPONSE_BYTES);
            JSONObject data = new JSONObject(raw);
            if (!validCatalog(kind, data)) {
                return null;
            }
            return new CachedCatalog(data, file.lastModified());
        } catch (Exception ignored) {
            return null;
        }
    }

    private void writeCatalog(String kind, JSONObject data) {
        File file = cacheFile(kind);
        if (file == null) {
            return;
        }
        try {
            File parent = file.getParentFile();
            if (parent != null && !parent.isDirectory()) {
                parent.mkdirs();
            }
            File temp = new File(file.getAbsolutePath() + ".tmp");
            try (FileOutputStream output = new FileOutputStream(temp)) {
                output.write(data.toString().getBytes(StandardCharsets.UTF_8));
                output.getFD().sync();
            }
            if (file.exists() && !file.delete()) {
                // Em Android/Linux o rename abaixo substitui; no Windows o harness
                // pode precisar de uma segunda tentativa.
            }
            if (!temp.renameTo(file)) {
                temp.delete();
            }
        } catch (Exception ignored) {
        }
    }

    private boolean validCatalog(String kind, JSONObject data) {
        if ("live".equals(kind)) {
            return data.optJSONArray("categories") != null && data.optJSONArray("streams") != null;
        }
        return data.optJSONArray("vodCategories") != null
            && data.optJSONArray("seriesCategories") != null
            && data.optJSONArray("vodStreams") != null
            && data.optJSONArray("series") != null
            && data.optJSONArray("seriesSeasons") != null;
    }

    // -----------------------------------------------------------------
    // Autenticação / HTTP
    // -----------------------------------------------------------------

    private String ensureToken(String stale) throws Exception {
        String current = token;
        if (current != null && (stale == null || !current.equals(stale))) {
            return current;
        }
        synchronized (tokenLock) {
            current = token;
            if (current != null && (stale == null || !current.equals(stale))) {
                return current;
            }
            String fresh = authenticate();
            token = fresh;
            return fresh;
        }
    }

    private String authenticate() throws Exception {
        JSONObject registration = request("POST", "/velo/mob/user/v1/register", registrationBody(), null);
        JSONObject info = registration.optJSONObject("info");
        String uname = info == null ? "" : info.optString("uname", "");
        String passwd = info == null ? "" : info.optString("passwd", "");
        String deviceId = info == null ? "" : info.optString("device_id", "");
        if (registration.optInt("code", -1) != 0 || uname.isEmpty() || passwd.isEmpty() || deviceId.isEmpty()) {
            String message = registration.optString("msg", "");
            if (message.isEmpty()) {
                message = "Não foi possível registrar a sessão convidada do VeloTv.";
            }
            throw new IllegalStateException(message);
        }

        JSONObject loginBody = new JSONObject();
        loginBody.put("username", uname);
        loginBody.put("password", passwd);
        loginBody.put("device_id", deviceId);
        loginBody.put("canal_code", "default");
        JSONObject login = request("POST", "/velo/mob/user/v1/login", loginBody, null);
        JSONObject tokenObject = login.optJSONObject("token");
        String access = tokenObject == null ? "" : tokenObject.optString("access", "");
        if (login.optInt("code", -1) != 0 || access.isEmpty()) {
            String message = login.optString("msg", "");
            if (message.isEmpty()) {
                message = "Não foi possível entrar na sessão convidada do VeloTv.";
            }
            throw new IllegalStateException(message);
        }
        return access;
    }

    private JSONObject registrationBody() throws Exception {
        byte[] raw = new byte[8];
        random.nextBytes(raw);
        StringBuilder androidId = new StringBuilder();
        for (byte value : raw) {
            androidId.append(String.format(Locale.ROOT, "%02x", value & 0xff));
        }
        JSONObject body = new JSONObject();
        body.put("android_id", androidId.toString());
        body.put("app_key", APP_KEY);
        body.put("board", "taro");
        body.put("brand", "samsung");
        body.put("cpu_abi", "arm64-v8a");
        body.put("cpu_id", "0000000000000001");
        body.put("device", "b0q");
        body.put("disk_info", "");
        body.put("display", "TP1A.220624.014");
        body.put("eth_mac", "02:00:00:00:00:00");
        body.put("fingerprint", "samsung/b0q:9/x:user/release-keys");
        body.put("gw_mac", "02:00:00:00:00:00");
        body.put("hardware", "qcom");
        body.put("host", "Build2");
        body.put("manufacturer", "samsung");
        body.put("ram_sz", "4,13 GB");
        body.put("rom_sz", "135 GB");
        body.put("android_sn", "unknown");
        body.put("ver_id", "1.4.0");
        body.put("wlan_mac", "02:00:00:00:00:00");
        return body;
    }

    private JSONObject request(String method, String path, JSONObject body, String accessToken) throws Exception {
        Map<String, String> headers = new HashMap<>();
        headers.put("Content-Type", "application/json");
        headers.put("Accept", "application/json");
        headers.put("Accept-Language", "pt-BR");
        headers.put("User-Agent", USER_AGENT);
        if (accessToken != null && !accessToken.isEmpty()) {
            headers.put("Authorization", "Bearer " + accessToken);
        }

        byte[] payload = body == null ? null : body.toString().getBytes(StandardCharsets.UTF_8);
        Http.Response response = Http.open(method, HOST + path, headers, payload, CONNECT_TIMEOUT_MS, TIMEOUT_MS);
        try {
            String raw = Http.readText(response.body, MAX_RESPONSE_BYTES);
            if (response.status == 401) {
                throw new VeloHttpException("Sessão do VeloTv expirada.", 401);
            }
            JSONObject decoded = null;
            try {
                decoded = new JSONObject(raw);
            } catch (Exception ignored) {
            }
            if (response.status < 200 || response.status >= 300) {
                String message = decoded == null ? "" : decoded.optString("msg", "");
                if (message.isEmpty()) {
                    message = "O VeloTv respondeu HTTP " + response.status + ".";
                }
                throw new VeloHttpException(message, response.status);
            }
            if (decoded == null) {
                throw new IllegalStateException("Resposta inválida do VeloTv.");
            }
            return decoded;
        } finally {
            response.close();
        }
    }

    private JSONObject getWithRetry(String path) throws Exception {
        String used = ensureToken(null);
        try {
            return request("GET", path, null, used);
        } catch (VeloHttpException error) {
            if (error.status != 401) {
                throw error;
            }
        }
        String fresh = ensureToken(used);
        return request("GET", path, null, fresh);
    }

    private Map<String, JSONObject> getMany(List<String> inputPaths) {
        List<String> paths = new ArrayList<>(new LinkedHashSet<>(inputPaths));
        LinkedHashMap<String, Future<JSONObject>> futures = new LinkedHashMap<>();
        for (String path : paths) {
            Callable<JSONObject> task = () -> getWithRetry(path);
            futures.put(path, pool.submit(task));
        }
        LinkedHashMap<String, JSONObject> result = new LinkedHashMap<>();
        for (Map.Entry<String, Future<JSONObject>> entry : futures.entrySet()) {
            JSONObject data = null;
            try {
                data = entry.getValue().get();
            } catch (ExecutionException ignored) {
            } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
            }
            result.put(entry.getKey(), data);
        }
        return result;
    }

    // -----------------------------------------------------------------
    // Canais ao vivo (stella)
    // -----------------------------------------------------------------

    private JSONObject buildLiveCatalog() throws Exception {
        ensureToken(null);
        String categoryPath = "/velo/mob/stella/v1/categories";
        String channelPath = "/velo/mob/stella/v1/channels?category_id=";
        Map<String, JSONObject> topResponses = getMany(Arrays.asList(categoryPath, channelPath));
        JSONObject categoryResponse = topResponses.get(categoryPath);
        JSONObject channelResponse = topResponses.get(channelPath);

        JSONArray rawCategories = categoryResponse == null ? null : categoryResponse.optJSONArray("categories");
        JSONArray rawChannels = channelResponse == null ? null : channelResponse.optJSONArray("channels");

        List<Category> categories = new ArrayList<>();
        List<String> categoryIds = new ArrayList<>();
        if (rawCategories != null) {
            for (int i = 0; i < rawCategories.length(); i++) {
                JSONObject category = rawCategories.optJSONObject(i);
                if (category == null) {
                    continue;
                }
                String id = valueString(category, "id");
                if (id.isEmpty()) {
                    continue;
                }
                String name = valueString(category, "display_name");
                if (name.isEmpty()) {
                    name = id;
                }
                categories.add(new Category(id, name));
                categoryIds.add(id);
            }
        }

        List<JSONObject> channels = new ArrayList<>();
        if (rawChannels != null) {
            for (int i = 0; i < rawChannels.length(); i++) {
                JSONObject channel = rawChannels.optJSONObject(i);
                if (channel != null && !valueString(channel, "_id").isEmpty() && !pickStreamUrl(channel).isEmpty()) {
                    channels.add(channel);
                }
            }
        }

        List<String> membershipPaths = new ArrayList<>();
        for (String categoryId : categoryIds) {
            membershipPaths.add("/velo/mob/stella/v1/channels?category_id=" + enc(categoryId));
        }
        Map<String, JSONObject> membershipResponses = getMany(membershipPaths);
        Map<String, List<String>> memberships = new HashMap<>();
        for (String categoryId : categoryIds) {
            JSONObject subset = membershipResponses.get("/velo/mob/stella/v1/channels?category_id=" + enc(categoryId));
            if (subset == null) {
                continue;
            }
            JSONArray subsetChannels = subset.optJSONArray("channels");
            if (subsetChannels == null) {
                continue;
            }
            for (int i = 0; i < subsetChannels.length(); i++) {
                JSONObject channel = subsetChannels.optJSONObject(i);
                if (channel == null) {
                    continue;
                }
                String channelId = valueString(channel, "_id");
                if (channelId.isEmpty()) {
                    continue;
                }
                List<String> ids = memberships.get(channelId);
                if (ids == null) {
                    ids = new ArrayList<>();
                    memberships.put(channelId, ids);
                }
                ids.add(categoryId);
            }
        }

        Set<String> knownCategoryIds = new HashSet<>(categoryIds);
        JSONArray streams = new JSONArray();
        boolean hasUncategorized = false;
        int index = 0;
        for (JSONObject channel : channels) {
            String channelId = valueString(channel, "_id");
            List<String> ids = new ArrayList<>();
            for (String candidate : memberships.getOrDefault(channelId, new ArrayList<>())) {
                if (knownCategoryIds.contains(candidate) && !ids.contains(candidate)) {
                    ids.add(candidate);
                }
            }
            if (ids.isEmpty()) {
                ids.add(UNCATEGORIZED_ID);
                hasUncategorized = true;
            }
            String displayName = scalarString(channel.opt("display_name")).trim();
            if (displayName.isEmpty()) {
                displayName = channelId;
            }
            String logo = valueString(channel, "logo");
            String poster = valueString(channel, "poster");

            JSONObject stream = new JSONObject();
            stream.put("num", ++index);
            stream.put("name", displayName);
            stream.put("stream_type", "live");
            stream.put("stream_id", channelId);
            stream.put("stream_icon", logo.isEmpty() ? poster : logo);
            stream.put("epg_channel_id", channelId);
            stream.put("added", "");
            stream.put("category_id", ids.get(0));
            stream.put("category_ids", stringArray(ids));
            stream.put("custom_sid", "");
            stream.put("tv_archive", 0);
            stream.put("direct_source", pickStreamUrl(channel));
            stream.put("tv_archive_duration", 0);
            streams.put(stream);
        }

        JSONArray mappedCategories = new JSONArray();
        for (Category category : categories) {
            mappedCategories.put(categoryJson(category));
        }
        if (hasUncategorized) {
            mappedCategories.put(categoryJson(new Category(UNCATEGORIZED_ID, "Outros")));
        }

        JSONObject result = new JSONObject();
        result.put("categories", mappedCategories);
        result.put("streams", streams);
        return result;
    }

    private JSONObject categoryJson(Category category) throws Exception {
        JSONObject result = new JSONObject();
        result.put("category_id", category.id);
        result.put("category_name", category.name);
        result.put("parent_id", 0);
        return result;
    }

    private JSONObject categoryJson(Category category, boolean parentZero) throws Exception {
        return categoryJson(category);
    }

    private String pickStreamUrl(JSONObject channel) {
        JSONArray streams = channel.optJSONArray("streams");
        List<String[]> valid = new ArrayList<>();
        if (streams != null) {
            for (int i = 0; i < streams.length(); i++) {
                JSONObject stream = streams.optJSONObject(i);
                if (stream == null) {
                    continue;
                }
                String url = valueString(stream, "url");
                if (!startsWithHttps(url)) {
                    continue;
                }
                valid.add(new String[]{url, valueString(stream, "resolution").toLowerCase(Locale.ROOT)});
            }
        }
        for (String preferred : QUALITY_ORDER) {
            for (String[] item : valid) {
                if (preferred.equals(item[1])) {
                    return item[0];
                }
            }
        }
        return valid.isEmpty() ? "" : valid.get(0)[0];
    }

    // -----------------------------------------------------------------
    // Filmes e séries (mar/v1)
    // -----------------------------------------------------------------

    private JSONObject buildVodCatalog() throws Exception {
        ensureToken(null);
        JSONObject topResponse = getWithRetry("/velo/mob/mar/v1/categories");
        JSONArray topCategories = topResponse.optJSONArray("categories");
        JSONObject moviesRoot = null;
        JSONObject seriesRoot = null;
        if (topCategories != null) {
            for (int i = 0; i < topCategories.length(); i++) {
                JSONObject category = topCategories.optJSONObject(i);
                if (category == null) {
                    continue;
                }
                String id = valueString(category, "_id");
                String name = valueString(category, "display_name");
                if (id.isEmpty() || name.isEmpty()) {
                    continue;
                }
                String label = normalizeLabel(name);
                if ("filmes".equals(label)) {
                    moviesRoot = category;
                }
                if ("series".equals(label)) {
                    seriesRoot = category;
                }
            }
        }
        if (moviesRoot == null || seriesRoot == null) {
            throw new IllegalStateException("Categorias de filmes e series do VeloTv nao encontradas.");
        }

        List<Category> movieCategories = categoryChildren(valueString(moviesRoot, "_id"));
        List<Category> seriesCategories = categoryChildren(valueString(seriesRoot, "_id"));

        JSONObject vodCatalog = new JSONObject();
        vodCatalog.put("vodCategories", categoriesJson(movieCategories));
        vodCatalog.put("seriesCategories", categoriesJson(seriesCategories));

        List<String> leafPaths = new ArrayList<>();
        for (Category category : movieCategories) {
            leafPaths.add(assetsPath(category.id));
        }
        for (Category category : seriesCategories) {
            leafPaths.add(assetsPath(category.id));
        }
        Map<String, JSONObject> leafResponses = getMany(leafPaths);

        LinkedHashMap<String, AssetEntry> movieMap = new LinkedHashMap<>();
        for (Category category : movieCategories) {
            JSONObject response = leafResponses.get(assetsPath(category.id));
            if (response == null) {
                continue;
            }
            JSONArray assets = response.optJSONArray("assets");
            if (assets == null) {
                continue;
            }
            for (int i = 0; i < assets.length(); i++) {
                JSONObject asset = assets.optJSONObject(i);
                if (asset == null) {
                    continue;
                }
                String id = valueString(asset, "_id");
                if (id.isEmpty() || !"MOVIE".equals(valueString(asset, "_type"))) {
                    continue;
                }
                AssetEntry entry = movieMap.get(id);
                if (entry == null) {
                    entry = new AssetEntry(asset);
                    movieMap.put(id, entry);
                }
                if (!entry.categoryIds.contains(category.id)) {
                    entry.categoryIds.add(category.id);
                }
            }
        }

        LinkedHashMap<String, AssetEntry> seasonMap = new LinkedHashMap<>();
        for (Category category : seriesCategories) {
            JSONObject response = leafResponses.get(assetsPath(category.id));
            if (response == null) {
                continue;
            }
            JSONArray assets = response.optJSONArray("assets");
            if (assets == null) {
                continue;
            }
            for (int i = 0; i < assets.length(); i++) {
                JSONObject asset = assets.optJSONObject(i);
                if (asset == null) {
                    continue;
                }
                String id = valueString(asset, "_id");
                String type = valueString(asset, "_type");
                if (id.isEmpty() || (!"SEASON".equals(type) && !"SERIES".equals(type))) {
                    continue;
                }
                AssetEntry entry = seasonMap.get(id);
                if (entry == null) {
                    entry = new AssetEntry(asset);
                    seasonMap.put(id, entry);
                }
                if (!entry.categoryIds.contains(category.id)) {
                    entry.categoryIds.add(category.id);
                }
            }
        }

        LinkedHashMap<String, SeriesGroup> groups = new LinkedHashMap<>();
        for (AssetEntry entry : seasonMap.values()) {
            JSONObject asset = entry.asset;
            String title = scalarString(asset.opt("title")).trim();
            if (title.isEmpty()) {
                continue;
            }
            String[] parts = splitSeasonTitle(title, scalarString(asset.opt("series_status")));
            String key = seriesKey(parts[0]);
            SeriesGroup group = groups.get(key);
            if (group == null) {
                group = new SeriesGroup(parts[0]);
                groups.put(key, group);
            }
            for (String categoryId : entry.categoryIds) {
                if (!group.categoryIds.contains(categoryId)) {
                    group.categoryIds.add(categoryId);
                }
            }
            double rating = doubleValue(asset.opt("score"));
            if (rating > group.rating) {
                group.rating = rating;
            }
            int seasonNumber = parseInt(parts[1], 1);
            boolean exists = false;
            for (SeasonEntry season : group.seasons) {
                if (season.season == seasonNumber) {
                    exists = true;
                    break;
                }
            }
            if (!exists) {
                group.seasons.add(new SeasonEntry(valueString(asset, "_id"), seasonNumber, assetPoster(asset)));
            }
        }

        JSONArray vodStreams = new JSONArray();
        int index = 0;
        for (AssetEntry entry : movieMap.values()) {
            JSONObject asset = entry.asset;
            String id = valueString(asset, "_id");
            String title = scalarString(asset.opt("title")).trim();
            if (title.isEmpty()) {
                title = id;
            }
            double score = doubleValue(asset.opt("score"));

            JSONObject stream = new JSONObject();
            stream.put("num", ++index);
            stream.put("name", title);
            stream.put("stream_id", id);
            stream.put("stream_icon", assetPoster(asset));
            stream.put("rating", scalarString(asset.opt("score")));
            stream.put("rating_5based", score / 2.0);
            stream.put("added", "");
            stream.put("category_id", entry.categoryIds.isEmpty() ? "" : entry.categoryIds.get(0));
            stream.put("category_ids", stringArray(entry.categoryIds));
            stream.put("container_extension", "m3u8");
            stream.put("direct_source", "");
            vodStreams.put(stream);
        }

        Set<Long> usedIds = new HashSet<>();
        JSONArray series = new JSONArray();
        JSONArray seriesSeasons = new JSONArray();
        int seriesIndex = 0;
        for (SeriesGroup group : groups.values()) {
            group.seasons.sort(Comparator.comparingInt(season -> season.season));
            long seriesId = fnv1a(seriesKey(group.name));
            while (usedIds.contains(seriesId)) {
                seriesId = (seriesId + 1L) & 0xFFFFFFFFL;
                if (seriesId == 0) {
                    seriesId = 1;
                }
            }
            usedIds.add(seriesId);
            String poster = group.seasons.isEmpty() ? "" : group.seasons.get(0).poster;

            JSONObject item = new JSONObject();
            item.put("num", ++seriesIndex);
            item.put("name", group.name);
            item.put("series_id", seriesId);
            item.put("cover", poster);
            item.put("plot", "");
            item.put("cast", "");
            item.put("director", "");
            item.put("genre", "");
            item.put("release_date", "");
            item.put("rating", group.rating > 0 ? numberText(group.rating) : "");
            item.put("rating_5based", group.rating / 2.0);
            item.put("backdrop_path", new JSONArray());
            item.put("youtube_trailer", "");
            item.put("episode_run_time", "");
            item.put("category_id", group.categoryIds.isEmpty() ? "" : group.categoryIds.get(0));
            item.put("category_ids", stringArray(group.categoryIds));
            series.put(item);

            JSONArray seasons = new JSONArray();
            for (SeasonEntry season : group.seasons) {
                JSONObject seasonJson = new JSONObject();
                seasonJson.put("id", season.id);
                seasonJson.put("season", season.season);
                seasonJson.put("poster", season.poster);
                seasons.put(seasonJson);
            }
            JSONObject groupJson = new JSONObject();
            groupJson.put("series_id", seriesId);
            groupJson.put("name", group.name);
            groupJson.put("rating", group.rating);
            groupJson.put("seasons", seasons);
            seriesSeasons.put(groupJson);
        }

        vodCatalog.put("vodStreams", vodStreams);
        vodCatalog.put("series", series);
        vodCatalog.put("seriesSeasons", seriesSeasons);
        return vodCatalog;
    }

    private String assetsPath(String categoryId) {
        return "/velo/mob/mar/v1/assets?id=" + enc(categoryId) + "&page=1&page_size=" + VOD_ITEMS_PER_CATEGORY;
    }

    private List<Category> categoryChildren(String parentId) throws Exception {
        JSONObject response = getWithRetry("/velo/mob/mar/v1/categories?pid=" + enc(parentId));
        JSONArray categories = response.optJSONArray("categories");
        List<Category> result = new ArrayList<>();
        if (categories == null) {
            return result;
        }
        for (int i = 0; i < categories.length(); i++) {
            JSONObject category = categories.optJSONObject(i);
            if (category == null) {
                continue;
            }
            String id = valueString(category, "_id");
            String name = valueString(category, "display_name");
            if (id.isEmpty() || name.isEmpty()) {
                continue;
            }
            if ("todos".equals(normalizeLabel(name))) {
                continue;
            }
            result.add(new Category(id, name));
        }
        return result;
    }

    private JSONArray categoriesJson(List<Category> categories) throws Exception {
        JSONArray result = new JSONArray();
        for (Category category : categories) {
            result.put(categoryJson(category));
        }
        return result;
    }

    private JSONObject mapVodDetails(JSONObject asset, String fallbackId) throws Exception {
        JSONObject result = new JSONObject();
        JSONArray images = asset.optJSONArray("images");
        String icon = imageUrl(asset, "icon");
        String poster = imageUrl(asset, "poster");
        if (poster.isEmpty()) {
            poster = icon;
        }
        JSONArray stages = new JSONArray();
        if (images != null) {
            for (int i = 0; i < images.length(); i++) {
                JSONObject image = images.optJSONObject(i);
                if (image != null
                    && "stage".equals(image.optString("type", ""))
                    && startsWithHttps(image.optString("url", ""))) {
                    stages.put(image.optString("url", ""));
                }
            }
        }
        String id = valueString(asset, "_id");
        if (id.isEmpty()) {
            id = fallbackId;
        }
        result.put("stream_id", id);
        result.put("name", scalarString(asset.opt("title")));
        result.put("container_extension", "m3u8");
        result.put("movie_image", icon);
        result.put("cover_big", poster);
        result.put("plot", scalarString(asset.opt("description")));
        result.put("genre", tagsText(asset.opt("tags")));
        result.put("duration", "");
        result.put("rating", scalarString(asset.opt("score")));
        result.put("release_date", scalarString(asset.opt("release_at")));
        result.put("cast", String.join(", ", peopleNames(asset.optJSONArray("actors"))));
        result.put("director", String.join(", ", peopleNames(asset.optJSONArray("directors"))));
        result.put("backdrop_path", stages);
        return result;
    }

    private String pickPlayUrl(JSONArray plays) {
        List<String[]> valid = new ArrayList<>();
        if (plays != null) {
            for (int i = 0; i < plays.length(); i++) {
                JSONObject play = plays.optJSONObject(i);
                if (play == null) {
                    continue;
                }
                String url = valueString(play, "url");
                if (!startsWithHttps(url)) {
                    continue;
                }
                valid.add(new String[]{url, scalarString(play.opt("resolution")).toLowerCase(Locale.ROOT)});
            }
        }
        for (String preferred : QUALITY_ORDER) {
            for (String[] item : valid) {
                if (preferred.equals(item[1])) {
                    return item[0];
                }
            }
        }
        return valid.isEmpty() ? "" : valid.get(0)[0];
    }

    private String assetPoster(JSONObject asset) {
        JSONArray posters = asset.optJSONArray("posters");
        if (posters == null || posters.length() == 0) {
            return "";
        }
        Object first = posters.opt(0);
        return first instanceof String ? (String) first : "";
    }

    private String imageUrl(JSONObject asset, String type) {
        JSONArray images = asset.optJSONArray("images");
        if (images == null) {
            return "";
        }
        for (int i = 0; i < images.length(); i++) {
            JSONObject image = images.optJSONObject(i);
            if (image != null && type.equals(image.optString("type", ""))) {
                String url = valueString(image, "url");
                if (startsWithHttps(url)) {
                    return url;
                }
            }
        }
        return "";
    }

    private List<String> peopleNames(JSONArray people) {
        List<String> names = new ArrayList<>();
        if (people == null) {
            return names;
        }
        for (int i = 0; i < people.length(); i++) {
            JSONObject person = people.optJSONObject(i);
            if (person == null) {
                continue;
            }
            String name = scalarString(person.opt("name")).trim();
            if (!name.isEmpty()) {
                names.add(name);
            }
        }
        return names;
    }

    private String tagsText(Object tags) {
        if (!(tags instanceof JSONArray)) {
            return scalarString(tags);
        }
        JSONArray array = (JSONArray) tags;
        List<String> names = new ArrayList<>();
        for (int i = 0; i < array.length(); i++) {
            String value = scalarString(array.opt(i)).trim();
            if (!value.isEmpty()) {
                names.add(value);
            }
        }
        return String.join(", ", names);
    }

    // -----------------------------------------------------------------
    // Utilitários
    // -----------------------------------------------------------------

    private static String[] splitSeasonTitle(String title, String status) {
        String clean = title == null ? "" : title.trim();
        Matcher matcher = SEASON_TITLE.matcher(clean);
        if (matcher.matches() && matcher.group(1) != null && !matcher.group(1).trim().isEmpty()) {
            int season = parseInt(matcher.group(2), 1);
            return new String[]{matcher.group(1).trim(), String.valueOf(season <= 0 ? 1 : season)};
        }
        Matcher statusMatcher = SERIES_STATUS.matcher(status == null ? "" : status);
        if (statusMatcher.find()) {
            int season = parseInt(statusMatcher.group(1), 1);
            String base = clean.isEmpty() ? "Série" : clean;
            return new String[]{base, String.valueOf(season <= 0 ? 1 : season)};
        }
        return new String[]{clean.isEmpty() ? "Série" : clean, "1"};
    }

    private static long fnv1a(String value) {
        int hash = 0x811c9dc5;
        for (byte raw : seriesKey(value).getBytes(StandardCharsets.UTF_8)) {
            hash ^= raw & 0xff;
            hash *= 16777619;
        }
        long result = hash & 0xFFFFFFFFL;
        return result == 0 ? 1 : result;
    }

    private static String seriesKey(String name) {
        String normalized = normalizeLabel(name);
        return normalized.replaceAll("\\s+", " ").trim();
    }

    private static String normalizeLabel(String value) {
        if (value == null) {
            return "";
        }
        String decomposed = Normalizer.normalize(value, Normalizer.Form.NFD);
        StringBuilder builder = new StringBuilder(decomposed.length());
        for (int i = 0; i < decomposed.length(); i++) {
            char character = decomposed.charAt(i);
            if (Character.getType(character) != Character.NON_SPACING_MARK) {
                builder.append(character);
            }
        }
        return builder.toString().toLowerCase(Locale.ROOT).trim();
    }

    private static String scalarString(Object value) {
        if (value == null || value == JSONObject.NULL) {
            return "";
        }
        if (value instanceof String) {
            return (String) value;
        }
        if (value instanceof Number) {
            return numberText(((Number) value).doubleValue());
        }
        if (value instanceof Boolean) {
            return ((Boolean) value) ? "1" : "";
        }
        return "";
    }

    private static String valueString(JSONObject object, String key) {
        Object value = object.opt(key);
        return value instanceof String ? (String) value : "";
    }

    private static String stringValue(JSONObject object, String key) {
        return valueString(object, key);
    }

    private static String numberText(double value) {
        if (Double.isNaN(value) || Double.isInfinite(value)) {
            return "";
        }
        if (value == Math.rint(value) && Math.abs(value) < 9_000_000_000_000_000.0) {
            return Long.toString((long) value);
        }
        String text = Double.toString(value);
        if (text.indexOf('E') >= 0 || text.indexOf('e') >= 0) {
            text = new java.math.BigDecimal(text).toPlainString();
        }
        if (text.contains(".")) {
            text = text.replaceAll("0+$", "").replaceAll("\\.$", "");
        }
        return text;
    }

    private static double doubleValue(Object value) {
        if (value instanceof Number) {
            return ((Number) value).doubleValue();
        }
        if (value instanceof String) {
            try {
                return Double.parseDouble(((String) value).trim());
            } catch (NumberFormatException ignored) {
            }
        }
        if (value instanceof Boolean) {
            return ((Boolean) value) ? 1 : 0;
        }
        return 0.0;
    }

    private static int parseInt(String value, int fallback) {
        if (value == null) {
            return fallback;
        }
        try {
            return Integer.parseInt(value.trim());
        } catch (NumberFormatException ignored) {
            return fallback;
        }
    }

    private static boolean startsWithHttps(String url) {
        return url != null && url.regionMatches(true, 0, "https://", 0, 8);
    }

    private static String enc(String value) {
        try {
            return URLEncoder.encode(value == null ? "" : value, "UTF-8").replace("+", "%20");
        } catch (Exception ignored) {
            return value == null ? "" : value;
        }
    }

    private static JSONArray stringArray(List<String> values) {
        JSONArray array = new JSONArray();
        for (String value : values) {
            array.put(value);
        }
        return array;
    }
}
