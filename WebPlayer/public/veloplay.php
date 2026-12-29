<?php
declare(strict_types=1);

if (!defined('IPTV_ELECTROM_VELOPLAY')) {
    http_response_code(404);
    exit;
}

/**
 * Fonte VeloTv (canais ao vivo, filmes e séries) do WebPlayer.
 *
 * Mantém todo o protocolo do app Android isolado do restante do api.php:
 * registro de aparelho convidado, login JWT, catálogo e escolha do HLS.
 * O token e as credenciais de convidado existem somente durante a coleta.
 */
const VL_HOST = 'https://fastcdn.bond';
const VL_APP_KEY = 'H47eqVxPJfyFJCdd';
const VL_USER_AGENT = 'okhttp/3.12.12';
const VL_TIMEOUT = 25;
const VL_CACHE_TTL = 300;
const VL_UNCATEGORIZED_ID = '__none';
const VL_VOD_ITEMS_PER_CATEGORY = 500;
/** Hosts de mídia do VeloTv (VOD) aceitos pelo proxy de mídia. */
const VL_MEDIA_HOSTS = ['cdncore.shop'];

class VeloPlayHttpException extends RuntimeException
{
    public int $status;

    public function __construct(string $message, int $status)
    {
        parent::__construct($message);
        $this->status = $status;
    }
}

/** @return array{0:int, 1:string} */
function vl_http(string $method, string $url, array $headers, ?string $body, int $timeout): array
{
    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        if ($ch === false) {
            throw new RuntimeException('Não foi possível iniciar a requisição ao VeloTv.');
        }

        curl_setopt_array($ch, [
            CURLOPT_CUSTOMREQUEST => $method,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_FOLLOWLOCATION => true,
            CURLOPT_MAXREDIRS => 3,
            CURLOPT_CONNECTTIMEOUT => 10,
            CURLOPT_TIMEOUT => $timeout,
            CURLOPT_HTTPHEADER => $headers,
            CURLOPT_ENCODING => '',
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_SSL_VERIFYHOST => 2,
        ]);
        if ($body !== null) {
            curl_setopt($ch, CURLOPT_POSTFIELDS, $body);
        }

        $raw = curl_exec($ch);
        $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        $error = curl_error($ch);
        curl_close($ch);

        if ($raw === false) {
            throw new RuntimeException('Falha ao contactar o VeloTv: ' . ($error !== '' ? $error : 'sem resposta'));
        }

        return [$status > 0 ? $status : 502, (string) $raw];
    }

    $context = stream_context_create([
        'http' => [
            'method' => $method,
            'header' => implode("\r\n", $headers),
            'content' => $body ?? '',
            'timeout' => $timeout,
            'ignore_errors' => true,
            'follow_location' => 1,
            'max_redirects' => 3,
        ],
        'ssl' => [
            'verify_peer' => true,
            'verify_peer_name' => true,
        ],
    ]);

    $raw = @file_get_contents($url, false, $context);
    if ($raw === false) {
        throw new RuntimeException('Falha ao contactar o VeloTv: habilite a extensão cURL ou allow_url_fopen.');
    }

    $status = 502;
    foreach ($http_response_header ?? [] as $line) {
        if (preg_match('#^HTTP/\S+\s+(\d{3})#', $line, $match) === 1) {
            $status = (int) $match[1];
        }
    }

    return [$status, (string) $raw];
}

function vl_request(string $method, string $path, ?array $body = null, ?string $token = null): array
{
    $payload = $body === null
        ? null
        : json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($payload === false) {
        throw new RuntimeException('Não foi possível serializar a requisição ao VeloTv.');
    }

    $headers = [
        'Content-Type: application/json',
        'Accept: application/json',
        'Accept-Language: pt-BR',
        'User-Agent: ' . VL_USER_AGENT,
    ];
    if ($token !== null && $token !== '') {
        $headers[] = 'Authorization: Bearer ' . $token;
    }

    [$status, $raw] = vl_http($method, VL_HOST . $path, $headers, $payload, VL_TIMEOUT);
    $decoded = json_decode($raw, true);

    if ($status === 401) {
        throw new VeloPlayHttpException('Sessão do VeloTv expirada.', 401);
    }
    if ($status < 200 || $status >= 300) {
        $message = is_array($decoded) && isset($decoded['msg']) && is_string($decoded['msg']) && $decoded['msg'] !== ''
            ? $decoded['msg']
            : 'O VeloTv respondeu HTTP ' . $status . '.';
        throw new VeloPlayHttpException($message, $status);
    }
    if (!is_array($decoded)) {
        throw new RuntimeException('Resposta inválida do VeloTv.');
    }

    return $decoded;
}

function vl_authenticate(): string
{
    $registration = vl_request('POST', '/velo/mob/user/v1/register', [
        'android_id' => bin2hex(random_bytes(8)),
        'app_key' => VL_APP_KEY,
        'board' => 'taro',
        'brand' => 'samsung',
        'cpu_abi' => 'arm64-v8a',
        'cpu_id' => '0000000000000001',
        'device' => 'b0q',
        'disk_info' => '',
        'display' => 'TP1A.220624.014',
        'eth_mac' => '02:00:00:00:00:00',
        'fingerprint' => 'samsung/b0q:9/x:user/release-keys',
        'gw_mac' => '02:00:00:00:00:00',
        'hardware' => 'qcom',
        'host' => 'Build2',
        'manufacturer' => 'samsung',
        'ram_sz' => '4,13 GB',
        'rom_sz' => '135 GB',
        'android_sn' => 'unknown',
        'ver_id' => '1.4.0',
        'wlan_mac' => '02:00:00:00:00:00',
    ]);

    $info = $registration['info'] ?? null;
    if ((int) ($registration['code'] ?? -1) !== 0
        || !is_array($info)
        || empty($info['uname'])
        || empty($info['passwd'])
        || empty($info['device_id'])) {
        $message = is_string($registration['msg'] ?? null) && $registration['msg'] !== ''
            ? $registration['msg']
            : 'Não foi possível registrar a sessão convidada do VeloTv.';
        throw new RuntimeException($message);
    }

    $login = vl_request('POST', '/velo/mob/user/v1/login', [
        'username' => (string) $info['uname'],
        'password' => (string) $info['passwd'],
        'device_id' => (string) $info['device_id'],
        'canal_code' => 'default',
    ]);
    $access = $login['token']['access'] ?? null;
    if ((int) ($login['code'] ?? -1) !== 0 || !is_string($access) || $access === '') {
        $message = is_string($login['msg'] ?? null) && $login['msg'] !== ''
            ? $login['msg']
            : 'Não foi possível entrar na sessão convidada do VeloTv.';
        throw new RuntimeException($message);
    }

    return $access;
}

function vl_get_with_retry(string $path, string &$token): array
{
    try {
        return vl_request('GET', $path, null, $token);
    } catch (VeloPlayHttpException $error) {
        if ($error->status !== 401) {
            throw $error;
        }
    }

    $token = vl_authenticate();
    return vl_request('GET', $path, null, $token);
}

/** Busca várias rotas em paralelo; mantém a ordem por caminho no resultado. */
function vl_get_many_with_retry(array $paths, string &$token): array
{
    $paths = array_values(array_unique($paths));
    $result = array_fill_keys($paths, null);
    if (!function_exists('curl_init') || !function_exists('curl_multi_init')) {
        foreach ($paths as $path) {
            try {
                $result[$path] = vl_get_with_retry($path, $token);
            } catch (Throwable $error) {
                $result[$path] = null;
            }
        }
        return $result;
    }

    $multi = curl_multi_init();
    $handles = [];
    foreach ($paths as $path) {
        $ch = curl_init(VL_HOST . $path);
        if ($ch === false) {
            continue;
        }
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_FOLLOWLOCATION => true,
            CURLOPT_MAXREDIRS => 3,
            CURLOPT_CONNECTTIMEOUT => 10,
            CURLOPT_TIMEOUT => VL_TIMEOUT,
            CURLOPT_HTTPHEADER => [
                'Authorization: Bearer ' . $token,
                'Accept: application/json',
                'Accept-Language: pt-BR',
                'User-Agent: ' . VL_USER_AGENT,
            ],
            CURLOPT_ENCODING => '',
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_SSL_VERIFYHOST => 2,
        ]);
        curl_multi_add_handle($multi, $ch);
        $handles[] = ['handle' => $ch, 'path' => $path];
    }

    do {
        $status = curl_multi_exec($multi, $running);
        if ($running) {
            curl_multi_select($multi, 1.0);
        }
    } while ($running && $status === CURLM_OK);

    $unauthorized = [];
    foreach ($handles as $entry) {
        $ch = $entry['handle'];
        $path = $entry['path'];
        $code = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        $raw = curl_multi_getcontent($ch);
        curl_multi_remove_handle($multi, $ch);
        curl_close($ch);
        if ($code === 401) {
            $unauthorized[] = $path;
            continue;
        }
        if ($code >= 200 && $code < 300 && is_string($raw)) {
            $decoded = json_decode($raw, true);
            if (is_array($decoded)) {
                $result[$path] = $decoded;
            }
        }
    }
    curl_multi_close($multi);

    foreach ($unauthorized as $path) {
        try {
            $result[$path] = vl_get_with_retry($path, $token);
        } catch (Throwable $error) {
            $result[$path] = null;
        }
    }
    return $result;
}

function vl_pick_stream(array $channel): string
{
    $streams = isset($channel['streams']) && is_array($channel['streams']) ? $channel['streams'] : [];
    $valid = [];
    foreach ($streams as $stream) {
        if (!is_array($stream)) {
            continue;
        }
        $url = $stream['url'] ?? '';
        if (!is_string($url) || stripos($url, 'https://') !== 0) {
            continue;
        }
        $valid[] = [
            'url' => $url,
            'q' => strtolower((string) ($stream['resolution'] ?? '')),
        ];
    }

    foreach (['hd', '720p', 'hd+', '1080p', 'uhd', '4k', '360p', '480p', 'sd'] as $preferred) {
        foreach ($valid as $stream) {
            if ($stream['q'] === $preferred) {
                return $stream['url'];
            }
        }
    }

    return $valid[0]['url'] ?? '';
}

function vl_build_catalog(): array
{
    $token = vl_authenticate();
    $topPaths = ['/velo/mob/stella/v1/categories', '/velo/mob/stella/v1/channels?category_id='];
    $topResponses = vl_get_many_with_retry($topPaths, $token);
    $categoryResponse = $topResponses[$topPaths[0]] ?? [];
    $channelResponse = $topResponses[$topPaths[1]] ?? [];

    $rawCategories = is_array($categoryResponse['categories'] ?? null)
        ? $categoryResponse['categories']
        : [];
    $rawChannels = is_array($channelResponse['channels'] ?? null)
        ? $channelResponse['channels']
        : [];

    $categories = [];
    $categoryIds = [];
    foreach ($rawCategories as $category) {
        if (!is_array($category)) {
            continue;
        }
        $id = isset($category['id']) && is_string($category['id']) ? $category['id'] : '';
        $name = isset($category['display_name']) && is_string($category['display_name'])
            ? $category['display_name']
            : $id;
        if ($id === '') {
            continue;
        }
        $categories[] = ['id' => $id, 'display_name' => $name];
        $categoryIds[] = $id;
    }

    $channels = [];
    foreach ($rawChannels as $channel) {
        if (is_array($channel)
            && isset($channel['_id'])
            && is_string($channel['_id'])
            && vl_pick_stream($channel) !== '') {
            $channels[] = $channel;
        }
    }

    $memberships = [];
    $membershipPaths = [];
    foreach ($categoryIds as $categoryId) {
        $membershipPaths[$categoryId] = '/velo/mob/stella/v1/channels?category_id=' . rawurlencode($categoryId);
    }
    $membershipResponses = vl_get_many_with_retry(array_values($membershipPaths), $token);
    foreach ($membershipPaths as $categoryId => $path) {
        $subset = $membershipResponses[$path] ?? null;
        if (!is_array($subset)) {
            // Uma categoria com falha não deve impedir o catálogo inteiro.
            continue;
        }
        foreach (($subset['channels'] ?? []) as $channel) {
            if (!is_array($channel)) {
                continue;
            }
            $channelId = isset($channel['_id']) && is_string($channel['_id']) ? $channel['_id'] : '';
            if ($channelId === '') {
                continue;
            }
            $memberships[$channelId][] = $categoryId;
        }
    }

    $streams = [];
    $hasUncategorized = false;
    $index = 0;
    foreach ($channels as $channel) {
        $channelId = (string) $channel['_id'];
        $ids = array_values(array_intersect($memberships[$channelId] ?? [], $categoryIds));
        if ($ids === []) {
            $ids = [VL_UNCATEGORIZED_ID];
            $hasUncategorized = true;
        }
        $name = isset($channel['display_name']) && is_string($channel['display_name'])
            && trim($channel['display_name']) !== ''
            ? trim($channel['display_name'])
            : $channelId;
        $logo = isset($channel['logo']) && is_string($channel['logo']) ? $channel['logo'] : '';
        $poster = isset($channel['poster']) && is_string($channel['poster']) ? $channel['poster'] : '';

        $streams[] = [
            'num' => ++$index,
            'name' => $name,
            'stream_type' => 'live',
            'stream_id' => $channelId,
            'stream_icon' => $logo !== '' ? $logo : $poster,
            'epg_channel_id' => $channelId,
            'added' => '',
            'category_id' => $ids[0],
            'category_ids' => array_values($ids),
            'custom_sid' => '',
            'tv_archive' => 0,
            'direct_source' => vl_pick_stream($channel),
            'tv_archive_duration' => 0,
        ];
    }

    $mappedCategories = [];
    foreach ($categories as $category) {
        $mappedCategories[] = [
            'category_id' => $category['id'],
            'category_name' => $category['display_name'],
            'parent_id' => 0,
        ];
    }
    if ($hasUncategorized) {
        $mappedCategories[] = [
            'category_id' => VL_UNCATEGORIZED_ID,
            'category_name' => 'Outros',
            'parent_id' => 0,
        ];
    }

    return ['categories' => $mappedCategories, 'streams' => $streams];
}

// ---------------------------------------------------------------------------
// VOD: filmes e séries (mar/v1)
// ---------------------------------------------------------------------------

function vl_str($value): string
{
    if ($value === null) {
        return '';
    }
    return is_scalar($value) ? (string) $value : '';
}

function vl_ascii_lower(string $value): string
{
    return strtolower(strtr($value, [
        'Á' => 'a', 'À' => 'a', 'Â' => 'a', 'Ã' => 'a', 'Ä' => 'a',
        'É' => 'e', 'È' => 'e', 'Ê' => 'e', 'Ë' => 'e',
        'Í' => 'i', 'Ì' => 'i', 'Î' => 'i', 'Ï' => 'i',
        'Ó' => 'o', 'Ò' => 'o', 'Ô' => 'o', 'Õ' => 'o', 'Ö' => 'o',
        'Ú' => 'u', 'Ù' => 'u', 'Û' => 'u', 'Ü' => 'u',
        'Ç' => 'c', 'Ñ' => 'n',
        'á' => 'a', 'à' => 'a', 'â' => 'a', 'ã' => 'a', 'ä' => 'a',
        'é' => 'e', 'è' => 'e', 'ê' => 'e', 'ë' => 'e',
        'í' => 'i', 'ì' => 'i', 'î' => 'i', 'ï' => 'i',
        'ó' => 'o', 'ò' => 'o', 'ô' => 'o', 'õ' => 'o', 'ö' => 'o',
        'ú' => 'u', 'ù' => 'u', 'û' => 'u', 'ü' => 'u',
        'ç' => 'c', 'ñ' => 'n',
    ]));
}

function vl_series_key(string $name): string
{
    $normalized = vl_ascii_lower(trim($name));
    return preg_replace('/\s+/', ' ', $normalized) ?? $normalized;
}

function vl_split_season_title(string $title, string $status = ''): array
{
    $clean = trim($title);
    if (preg_match('/^(.*?)(?:\s*[-–—]\s*)?(?:Temp(?:orada)?\.?\s*(\d+))\s*$/iu', $clean, $match) === 1
        && trim($match[1]) !== '') {
        return ['base' => trim($match[1]), 'season' => ((int) $match[2]) ?: 1];
    }
    if (preg_match('/^S(\d+)-/i', $status, $match) === 1) {
        return ['base' => $clean !== '' ? $clean : 'Série', 'season' => ((int) $match[1]) ?: 1];
    }
    return ['base' => $clean !== '' ? $clean : 'Série', 'season' => 1];
}

function vl_hash_series_id(string $name): int
{
    $normalized = vl_series_key($name);
    $hash = 2166136261;
    $length = strlen($normalized);
    for ($i = 0; $i < $length; $i++) {
        $hash ^= ord($normalized[$i]);
        $hash = ($hash * 16777619) & 0xFFFFFFFF;
    }
    $hash &= 0xFFFFFFFF;
    return $hash !== 0 ? $hash : 1;
}

function vl_asset_poster(array $asset): string
{
    $posters = isset($asset['posters']) && is_array($asset['posters']) ? $asset['posters'] : [];
    return isset($posters[0]) && is_string($posters[0]) ? $posters[0] : '';
}

/** @return string[] */
function vl_people_names($people): array
{
    if (!is_array($people)) {
        return [];
    }
    $names = [];
    foreach ($people as $person) {
        if (!is_array($person)) {
            continue;
        }
        $name = trim(vl_str($person['name'] ?? ''));
        if ($name !== '') {
            $names[] = $name;
        }
    }
    return $names;
}

function vl_tags_text($tags): string
{
    if (!is_array($tags)) {
        return vl_str($tags);
    }
    $names = [];
    foreach ($tags as $tag) {
        $value = trim(vl_str($tag));
        if ($value !== '') {
            $names[] = $value;
        }
    }
    return implode(', ', $names);
}

function vl_image_url(array $asset, string $type): string
{
    $images = isset($asset['images']) && is_array($asset['images']) ? $asset['images'] : [];
    foreach ($images as $image) {
        if (is_array($image)
            && ($image['type'] ?? '') === $type
            && isset($image['url'])
            && is_string($image['url'])
            && stripos($image['url'], 'https://') === 0) {
            return $image['url'];
        }
    }
    return '';
}

function vl_pick_play_url($plays): string
{
    if (!is_array($plays)) {
        return '';
    }
    $valid = [];
    foreach ($plays as $play) {
        if (!is_array($play)) {
            continue;
        }
        $url = isset($play['url']) && is_string($play['url']) ? $play['url'] : '';
        if (stripos($url, 'https://') !== 0) {
            continue;
        }
        $valid[] = ['url' => $url, 'q' => strtolower(vl_str($play['resolution'] ?? ''))];
    }
    foreach (['hd', '720p', 'hd+', '1080p', 'uhd', '4k', '360p', '480p', 'sd'] as $preferred) {
        foreach ($valid as $play) {
            if ($play['q'] === $preferred) {
                return $play['url'];
            }
        }
    }
    return $valid[0]['url'] ?? '';
}

function vl_map_vod_details(array $asset, string $fallbackId): array
{
    $images = isset($asset['images']) && is_array($asset['images']) ? $asset['images'] : [];
    $icon = vl_image_url($asset, 'icon');
    $poster = vl_image_url($asset, 'poster');
    if ($poster === '') {
        $poster = $icon;
    }
    $stages = [];
    foreach ($images as $image) {
        if (is_array($image)
            && ($image['type'] ?? '') === 'stage'
            && isset($image['url'])
            && is_string($image['url'])
            && stripos($image['url'], 'https://') === 0) {
            $stages[] = $image['url'];
        }
    }

    return [
        'stream_id' => isset($asset['_id']) && is_string($asset['_id']) ? $asset['_id'] : $fallbackId,
        'name' => vl_str($asset['title'] ?? ''),
        'container_extension' => 'm3u8',
        'movie_image' => $icon,
        'cover_big' => $poster,
        'plot' => vl_str($asset['description'] ?? ''),
        'genre' => vl_tags_text($asset['tags'] ?? ''),
        'duration' => '',
        'rating' => vl_str($asset['score'] ?? ''),
        'release_date' => vl_str($asset['release_at'] ?? ''),
        'cast' => implode(', ', vl_people_names($asset['actors'] ?? [])),
        'director' => implode(', ', vl_people_names($asset['directors'] ?? [])),
        'backdrop_path' => $stages,
    ];
}

function vl_normalize_label(string $value): string
{
    return trim(vl_ascii_lower($value));
}

function vl_category_children(string $parentId, string &$token): array
{
    $response = vl_get_with_retry(
        '/velo/mob/mar/v1/categories?pid=' . rawurlencode($parentId),
        $token
    );
    $categories = isset($response['categories']) && is_array($response['categories'])
        ? $response['categories']
        : [];
    $result = [];
    foreach ($categories as $category) {
        if (is_array($category)
            && isset($category['_id'], $category['display_name'])
            && is_string($category['_id'])
            && is_string($category['display_name'])
            && $category['_id'] !== ''
            && vl_normalize_label($category['display_name']) !== 'todos') {
            $result[] = ['id' => $category['_id'], 'display_name' => $category['display_name']];
        }
    }
    return $result;
}

function vl_category_public(array $category): array
{
    return [
        'category_id' => $category['id'],
        'category_name' => $category['display_name'],
        'parent_id' => 0,
    ];
}

function vl_build_vod_catalog(): array
{
    $token = vl_authenticate();
    $topResponse = vl_get_with_retry('/velo/mob/mar/v1/categories', $token);
    $top = isset($topResponse['categories']) && is_array($topResponse['categories']) ? $topResponse['categories'] : [];
    $moviesRoot = null;
    $seriesRoot = null;
    foreach ($top as $category) {
        if (!is_array($category) || !isset($category['_id'], $category['display_name']) || !is_string($category['_id']) || !is_string($category['display_name'])) {
            continue;
        }
        $label = vl_normalize_label($category['display_name']);
        if ($label === 'filmes') {
            $moviesRoot = $category;
        }
        if ($label === 'series') {
            $seriesRoot = $category;
        }
    }
    if ($moviesRoot === null || $seriesRoot === null) {
        throw new RuntimeException('Categorias de filmes e series do VeloTv nao encontradas.');
    }

    $movieCategories = vl_category_children((string) $moviesRoot['_id'], $token);
    $seriesCategories = vl_category_children((string) $seriesRoot['_id'], $token);
    $movieMap = [];
    $seasonMap = [];

    $leafPaths = [];
    foreach (array_merge($movieCategories, $seriesCategories) as $category) {
        $leafPaths[] = '/velo/mob/mar/v1/assets?id=' . rawurlencode($category['id'])
            . '&page=1&page_size=' . VL_VOD_ITEMS_PER_CATEGORY;
    }
    $leafResponses = vl_get_many_with_retry($leafPaths, $token);

    foreach ($movieCategories as $category) {
        $path = '/velo/mob/mar/v1/assets?id=' . rawurlencode($category['id'])
            . '&page=1&page_size=' . VL_VOD_ITEMS_PER_CATEGORY;
        $response = $leafResponses[$path] ?? null;
        if (!is_array($response)) {
            continue;
        }
        foreach (($response['assets'] ?? []) as $asset) {
            if (!is_array($asset) || !isset($asset['_id']) || !is_string($asset['_id']) || $asset['_id'] === '') {
                continue;
            }
            if (($asset['_type'] ?? '') !== 'MOVIE') {
                continue;
            }
            if (!isset($movieMap[$asset['_id']])) {
                $movieMap[$asset['_id']] = ['asset' => $asset, 'category_ids' => []];
            }
            if (!in_array($category['id'], $movieMap[$asset['_id']]['category_ids'], true)) {
                $movieMap[$asset['_id']]['category_ids'][] = $category['id'];
            }
        }
    }

    foreach ($seriesCategories as $category) {
        $path = '/velo/mob/mar/v1/assets?id=' . rawurlencode($category['id'])
            . '&page=1&page_size=' . VL_VOD_ITEMS_PER_CATEGORY;
        $response = $leafResponses[$path] ?? null;
        if (!is_array($response)) {
            continue;
        }
        foreach (($response['assets'] ?? []) as $asset) {
            if (!is_array($asset) || !isset($asset['_id']) || !is_string($asset['_id']) || $asset['_id'] === '') {
                continue;
            }
            $type = $asset['_type'] ?? '';
            if ($type !== 'SEASON' && $type !== 'SERIES') {
                continue;
            }
            if (!isset($seasonMap[$asset['_id']])) {
                $seasonMap[$asset['_id']] = ['asset' => $asset, 'category_ids' => []];
            }
            if (!in_array($category['id'], $seasonMap[$asset['_id']]['category_ids'], true)) {
                $seasonMap[$asset['_id']]['category_ids'][] = $category['id'];
            }
        }
    }

    $groups = [];
    foreach ($seasonMap as $entry) {
        $asset = $entry['asset'];
        $title = trim(vl_str($asset['title'] ?? ''));
        if ($title === '') {
            continue;
        }
        $parts = vl_split_season_title($title, vl_str($asset['series_status'] ?? ''));
        $key = vl_series_key($parts['base']);
        if (!isset($groups[$key])) {
            $groups[$key] = ['name' => $parts['base'], 'rating' => 0.0, 'seasons' => [], 'category_ids' => []];
        }
        foreach ($entry['category_ids'] as $categoryId) {
            if (!in_array($categoryId, $groups[$key]['category_ids'], true)) {
                $groups[$key]['category_ids'][] = $categoryId;
            }
        }
        $rating = (float) vl_str($asset['score'] ?? 0);
        if ($rating > $groups[$key]['rating']) {
            $groups[$key]['rating'] = $rating;
        }
        $seasonNumber = (int) $parts['season'];
        $exists = false;
        foreach ($groups[$key]['seasons'] as $season) {
            if ($season['season'] === $seasonNumber) {
                $exists = true;
                break;
            }
        }
        if (!$exists) {
            $groups[$key]['seasons'][] = [
                'id' => $asset['_id'],
                'season' => $seasonNumber,
                'poster' => vl_asset_poster($asset),
            ];
        }
    }

    $vodStreams = [];
    foreach (array_values($movieMap) as $index => $entry) {
        $asset = $entry['asset'];
        $categoryIds = array_values($entry['category_ids']);
        $vodStreams[] = [
            'num' => $index + 1,
            'name' => trim(vl_str($asset['title'] ?? '')) ?: $asset['_id'],
            'stream_id' => $asset['_id'],
            'stream_icon' => vl_asset_poster($asset),
            'rating' => vl_str($asset['score'] ?? ''),
            'rating_5based' => ((float) vl_str($asset['score'] ?? 0)) / 2,
            'added' => '',
            'category_id' => $categoryIds[0] ?? '',
            'category_ids' => $categoryIds,
            'container_extension' => 'm3u8',
            'direct_source' => '',
        ];
    }

    $usedIds = [];
    $series = [];
    $seriesSeasons = [];
    foreach ($groups as $group) {
        usort($group['seasons'], static fn (array $a, array $b): int => $a['season'] <=> $b['season']);
        $seriesId = vl_hash_series_id($group['name']);
        while (isset($usedIds[$seriesId])) {
            $seriesId = ($seriesId + 1) & 0xFFFFFFFF;
            if ($seriesId === 0) {
                $seriesId = 1;
            }
        }
        $usedIds[$seriesId] = true;
        $poster = $group['seasons'][0]['poster'] ?? '';
        $rating = $group['rating'] > 0 ? (string) $group['rating'] : '';
        $categoryIds = array_values($group['category_ids']);
        $series[] = [
            'num' => count($series) + 1,
            'name' => $group['name'],
            'series_id' => $seriesId,
            'cover' => $poster,
            'plot' => '',
            'cast' => '',
            'director' => '',
            'genre' => '',
            'release_date' => '',
            'rating' => $rating,
            'rating_5based' => $group['rating'] / 2,
            'backdrop_path' => [],
            'youtube_trailer' => '',
            'episode_run_time' => '',
            'category_id' => $categoryIds[0] ?? '',
            'category_ids' => $categoryIds,
        ];
        $seriesSeasons[] = [
            'series_id' => $seriesId,
            'name' => $group['name'],
            'rating' => $group['rating'],
            'seasons' => $group['seasons'],
        ];
    }

    return [
        'vodCategories' => array_map('vl_category_public', $movieCategories),
        'seriesCategories' => array_map('vl_category_public', $seriesCategories),
        'vodStreams' => $vodStreams,
        'series' => $series,
        'seriesSeasons' => $seriesSeasons,
    ];
}

function vl_vod_info(string $id): array
{
    $id = trim($id);
    if ($id === '') {
        throw new RuntimeException('Filme do VeloTv não informado.');
    }
    $token = vl_authenticate();
    $response = vl_get_with_retry('/velo/mob/mar/v1/asset/' . rawurlencode($id) . '/detail', $token);
    $asset = $response['asset'] ?? null;
    if (!is_array($asset)) {
        throw new RuntimeException('Filme do VeloTv não encontrado.');
    }
    return vl_map_vod_details($asset, $id);
}

function vl_series_details(int $seriesId): array
{
    $catalog = vl_vod_catalog(false);
    $group = null;
    foreach ($catalog['seriesSeasons'] as $candidate) {
        if ((int) $candidate['series_id'] === $seriesId) {
            $group = $candidate;
            break;
        }
    }
    if ($group === null) {
        throw new RuntimeException('Série do VeloTv não encontrada.');
    }

    $token = vl_authenticate();
    $primary = null;
    $seasons = [];
    $episodes = [];
    $seasonPaths = [];
    foreach ($group['seasons'] as $index => $season) {
        $seasonPaths[$index] = '/velo/mob/mar/v1/asset/' . rawurlencode((string) $season['id']) . '/detail';
    }
    $seasonResponses = vl_get_many_with_retry($seasonPaths, $token);
    foreach ($group['seasons'] as $index => $season) {
        $seasonNumber = (int) $season['season'];
        $asset = [];
        $response = $seasonResponses[$seasonPaths[$index]] ?? null;
        if (is_array($response) && isset($response['asset']) && is_array($response['asset'])) {
            $asset = $response['asset'];
        }
        if ($primary === null && $asset !== []) {
            $primary = $asset;
        }

        $items = isset($asset['children']['items']) && is_array($asset['children']['items'])
            ? $asset['children']['items']
            : [];
        $total = isset($asset['children']['total'])
            ? (int) $asset['children']['total']
            : count($items);
        $seasons[] = [
            'season_number' => $seasonNumber,
            'name' => 'Temporada ' . $seasonNumber,
            'cover' => (string) ($season['poster'] ?? ''),
            'episode_count' => $total,
        ];
        foreach ($items as $index => $child) {
            if (!is_array($child)
                || !isset($child['_id'])
                || !is_string($child['_id'])
                || $child['_id'] === '') {
                continue;
            }
            $episodeNumber = isset($child['seq']) ? (int) $child['seq'] : $index + 1;
            if ($episodeNumber <= 0) {
                $episodeNumber = $index + 1;
            }
            $title = trim(vl_str($child['title'] ?? ''));
            if ($title === '') {
                $title = 'Episódio ' . $episodeNumber;
            }
            $episodes[] = [
                'id' => $child['_id'],
                'episode_num' => $episodeNumber,
                'season' => $seasonNumber,
                'title' => $title,
                'container_extension' => 'm3u8',
                'plot' => '',
                'image' => '',
                'duration' => '',
            ];
        }
    }

    usort(
        $episodes,
        static fn (array $a, array $b): int => ($a['season'] <=> $b['season'])
            ?: ($a['episode_num'] <=> $b['episode_num'])
    );

    $primaryAsset = is_array($primary) ? $primary : [];
    $cover = vl_image_url($primaryAsset, 'poster');
    if ($cover === '') {
        $cover = (string) ($group['seasons'][0]['poster'] ?? '');
    }
    $rating = isset($primaryAsset['score'])
        ? vl_str($primaryAsset['score'])
        : ($group['rating'] > 0 ? (string) $group['rating'] : '');

    return [
        'name' => $group['name'],
        'cover' => $cover,
        'plot' => vl_str($primaryAsset['description'] ?? ''),
        'cast' => implode(', ', vl_people_names($primaryAsset['actors'] ?? [])),
        'director' => implode(', ', vl_people_names($primaryAsset['directors'] ?? [])),
        'genre' => vl_tags_text($primaryAsset['tags'] ?? ''),
        'release_date' => vl_str($primaryAsset['release_at'] ?? ''),
        'rating' => $rating,
        'seasons' => $seasons,
        'episodes' => $episodes,
    ];
}

function vl_play_url(string $id): string
{
    $id = trim($id);
    if ($id === '') {
        throw new RuntimeException('Conteúdo do VeloTv não informado.');
    }
    $token = vl_authenticate();
    $response = vl_get_with_retry('/velo/mob/mar/v1/asset/' . rawurlencode($id) . '/playinfo', $token);
    $url = vl_pick_play_url($response['info']['play'] ?? []);
    if ($url === '') {
        throw new RuntimeException('Conteúdo do VeloTv sem stream disponível.');
    }
    return $url;
}

function vl_read_catalog(string $file): ?array
{
    if (!is_file($file)) {
        return null;
    }
    $raw = @file_get_contents($file);
    if ($raw === false) {
        return null;
    }
    $data = json_decode($raw, true);
    if (!is_array($data)
        || !isset($data['categories'], $data['streams'])
        || !is_array($data['categories'])
        || !is_array($data['streams'])) {
        return null;
    }
    return $data;
}

function vl_catalog_uncached(bool $refresh, string $file): array
{
    if (!$refresh && is_file($file) && (time() - (int) @filemtime($file)) < VL_CACHE_TTL) {
        $cached = vl_read_catalog($file);
        if ($cached !== null) {
            return $cached;
        }
    }

    try {
        $catalog = vl_build_catalog();
    } catch (Throwable $error) {
        $stale = vl_read_catalog($file);
        if ($stale !== null) {
            return $stale;
        }
        throw $error;
    }

    $json = json_encode($catalog, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($json !== false && @file_put_contents($file, $json, LOCK_EX) !== false) {
        @chmod($file, 0600);
    }
    return $catalog;
}

/** Catálogo do VeloTv com cache em disco e fallback para a última cópia. */
function vl_catalog(bool $refresh = false): array
{
    $file = rtrim(sys_get_temp_dir(), DIRECTORY_SEPARATOR)
        . DIRECTORY_SEPARATOR
        . 'iptv-electrom-veloplay-'
        . substr(hash('sha256', __DIR__), 0, 12)
        . '.json';
    $lock = @fopen($file . '.lock', 'c');
    if ($lock === false) {
        return vl_catalog_uncached($refresh, $file);
    }

    try {
        if (!flock($lock, LOCK_EX)) {
            return vl_catalog_uncached($refresh, $file);
        }

        if (!$refresh && is_file($file) && (time() - (int) @filemtime($file)) < VL_CACHE_TTL) {
            $cached = vl_read_catalog($file);
            if ($cached !== null) {
                return $cached;
            }
        }

        try {
            $catalog = vl_build_catalog();
        } catch (Throwable $error) {
            $stale = vl_read_catalog($file);
            if ($stale !== null) {
                return $stale;
            }
            throw $error;
        }

        $tmp = $file . '.' . bin2hex(random_bytes(4)) . '.tmp';
        $json = json_encode($catalog, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        if ($json !== false && @file_put_contents($tmp, $json, LOCK_EX) !== false) {
            @chmod($tmp, 0600);
            if (!@rename($tmp, $file)) {
                @unlink($tmp);
            }
        } else {
            @unlink($tmp);
        }

        return $catalog;
    } finally {
        flock($lock, LOCK_UN);
        fclose($lock);
    }
}

function vl_read_vod_catalog(string $file): ?array
{
    if (!is_file($file)) {
        return null;
    }
    $raw = @file_get_contents($file);
    if ($raw === false) {
        return null;
    }
    $data = json_decode($raw, true);
    if (!is_array($data)
        || !isset(
            $data['vodCategories'],
            $data['seriesCategories'],
            $data['vodStreams'],
            $data['series'],
            $data['seriesSeasons']
        )
        || !is_array($data['vodCategories'])
        || !is_array($data['seriesCategories'])
        || !is_array($data['vodStreams'])
        || !is_array($data['series'])
        || !is_array($data['seriesSeasons'])) {
        return null;
    }
    return $data;
}

function vl_vod_catalog_uncached(bool $refresh, string $file): array
{
    if (!$refresh && is_file($file) && (time() - (int) @filemtime($file)) < VL_CACHE_TTL) {
        $cached = vl_read_vod_catalog($file);
        if ($cached !== null) {
            return $cached;
        }
    }

    try {
        $catalog = vl_build_vod_catalog();
    } catch (Throwable $error) {
        $stale = vl_read_vod_catalog($file);
        if ($stale !== null) {
            return $stale;
        }
        throw $error;
    }

    $json = json_encode($catalog, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($json !== false && @file_put_contents($file, $json, LOCK_EX) !== false) {
        @chmod($file, 0600);
    }
    return $catalog;
}

/** Catálogo de filmes/séries do VeloTv com cache em disco e fallback. */
function vl_vod_catalog(bool $refresh = false): array
{
    $file = rtrim(sys_get_temp_dir(), DIRECTORY_SEPARATOR)
        . DIRECTORY_SEPARATOR
        . 'iptv-electrom-veloplay-vod-'
        . substr(hash('sha256', __DIR__), 0, 12)
        . '.json';
    $lock = @fopen($file . '.lock', 'c');
    if ($lock === false) {
        return vl_vod_catalog_uncached($refresh, $file);
    }

    try {
        if (!flock($lock, LOCK_EX)) {
            return vl_vod_catalog_uncached($refresh, $file);
        }

        if (!$refresh && is_file($file) && (time() - (int) @filemtime($file)) < VL_CACHE_TTL) {
            $cached = vl_read_vod_catalog($file);
            if ($cached !== null) {
                return $cached;
            }
        }

        try {
            $catalog = vl_build_vod_catalog();
        } catch (Throwable $error) {
            $stale = vl_read_vod_catalog($file);
            if ($stale !== null) {
                return $stale;
            }
            throw $error;
        }

        $tmp = $file . '.' . bin2hex(random_bytes(4)) . '.tmp';
        $json = json_encode($catalog, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        if ($json !== false && @file_put_contents($tmp, $json, LOCK_EX) !== false) {
            @chmod($tmp, 0600);
            if (!@rename($tmp, $file)) {
                @unlink($tmp);
            }
        } else {
            @unlink($tmp);
        }

        return $catalog;
    } finally {
        flock($lock, LOCK_UN);
        fclose($lock);
    }
}
