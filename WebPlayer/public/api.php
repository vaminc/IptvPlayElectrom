<?php
declare(strict_types=1);

/**
 * Backend mínimo do IPTV Electrom WebPlayer.
 *
 * O app desktop fala com o Xtream Codes pelo processo principal do Electron
 * (sem CORS). No navegador isso não existe, então este arquivo faz esse papel:
 *
 *   a=config  -> capacidades públicas (GET)
 *   a=api     -> POST JSON { server, username, password, action?, params? }
 *                repassa a chamada para player_api.php e devolve o JSON bruto
 *   a=proxy   -> GET u=<base64url>
 *                repassa uma playlist (reescrevendo as URIs) ou um segmento
 *   a=veloplay -> POST JSON { action?, refresh?, id? }
 *                devolve o catálogo VeloTv (ao vivo, filmes e séries)
 *
 * Requer PHP 8.0+ com a extensão cURL.
 */

ini_set('display_errors', '0');
set_time_limit(0);

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') {
    header('Access-Control-Allow-Origin: *');
    header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
    header('Access-Control-Allow-Headers: Content-Type');
    exit;
}

$config = require __DIR__ . '/config.php';
if (!defined('IPTV_ELECTROM_VELOPLAY')) {
    define('IPTV_ELECTROM_VELOPLAY', true);
}
require_once __DIR__ . '/veloplay.php';

$body = null;
if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'POST') {
    $raw = file_get_contents('php://input');
    if (is_string($raw) && $raw !== '') {
        $decoded = json_decode($raw, true);
        $body = is_array($decoded) ? $decoded : null;
    }
}

$action = isset($_GET['a']) && $_GET['a'] !== '' ? (string) $_GET['a'] : '';
if ($action === '') {
    // A ação pode vir no corpo JSON (é o que o cliente faz).
    $action = is_string($body['a'] ?? null) ? (string) $body['a'] : 'config';
}

switch ($action) {
    case 'config':
        respondJson([
            'ok' => true,
            'data' => [
                'proxyStreams' => (bool) ($config['proxy_streams'] ?? true),
                'version' => '0.1.0',
            ],
        ]);
        break;

    case 'api':
        handleApi($config, $body);
        break;

    case 'proxy':
        handleProxy($config);
        break;

    case 'veloplay':
        handleVeloPlay($body);
        break;

    default:
        respondJson(['ok' => false, 'error' => 'Ação desconhecida.'], 404);
}

// ---------------------------------------------------------------------------
// API do Xtream
// ---------------------------------------------------------------------------

function handleVeloPlay(?array $body): void
{
    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') {
        respondJson(['ok' => false, 'error' => 'Use POST para consultar o VeloTv.'], 405);
    }

    $body = $body ?? [];
    $action = is_string($body['action'] ?? null) && $body['action'] !== ''
        ? $body['action']
        : 'live';
    $refresh = (bool) ($body['refresh'] ?? false);
    $id = is_string($body['id'] ?? null) || is_int($body['id'] ?? null)
        ? (string) $body['id']
        : '';

    try {
        switch ($action) {
            case 'live':
                $catalog = vl_catalog($refresh);
                respondJson([
                    'ok' => true,
                    'data' => [
                        'categories' => $catalog['categories'],
                        'streams' => $catalog['streams'],
                    ],
                ]);
                break;

            case 'vod':
                $catalog = vl_vod_catalog($refresh);
                respondJson([
                    'ok' => true,
                    'data' => [
                        'vodCategories' => $catalog['vodCategories'],
                        'vodStreams' => $catalog['vodStreams'],
                        'seriesCategories' => $catalog['seriesCategories'],
                        'series' => $catalog['series'],
                    ],
                ]);
                break;

            case 'vod_info':
                if ($id === '') {
                    respondJson(['ok' => false, 'error' => 'Filme não informado.'], 400);
                }
                respondJson(['ok' => true, 'data' => vl_vod_info($id)]);
                break;

            case 'vod_url':
                if ($id === '') {
                    respondJson(['ok' => false, 'error' => 'Filme não informado.'], 400);
                }
                respondJson(['ok' => true, 'data' => ['url' => vl_play_url($id)]]);
                break;

            case 'series_info':
                $seriesId = (int) $id;
                if ($seriesId <= 0) {
                    respondJson(['ok' => false, 'error' => 'Série não informada.'], 400);
                }
                respondJson(['ok' => true, 'data' => vl_series_details($seriesId)]);
                break;

            case 'series_url':
                if ($id === '') {
                    respondJson(['ok' => false, 'error' => 'Episódio não informado.'], 400);
                }
                respondJson(['ok' => true, 'data' => ['url' => vl_play_url($id)]]);
                break;

            default:
                respondJson(['ok' => false, 'error' => 'Ação VeloTv desconhecida.'], 404);
        }
    } catch (Throwable $error) {
        respondJson(['ok' => false, 'error' => $error->getMessage()], 502);
    }
}

function handleApi(array $config, ?array $body): void
{
    if (!is_array($body)) {
        respondJson(['ok' => false, 'error' => 'Corpo da requisição inválido.'], 400);
    }

    $server = normalizeServer((string) ($body['server'] ?? ''));
    $username = trim((string) ($body['username'] ?? ''));
    $password = (string) ($body['password'] ?? '');
    $action = trim((string) ($body['action'] ?? ''));
    $params = is_array($body['params'] ?? null) ? $body['params'] : [];

    if ($server === null) {
        respondJson(['ok' => false, 'error' => 'URL do servidor inválida.'], 400);
    }
    if (!hostAllowed($server, $config)) {
        respondJson(['ok' => false, 'error' => 'Servidor não permitido pela configuração.'], 403);
    }
    if ($username === '' || $password === '') {
        respondJson(['ok' => false, 'error' => 'Informe usuário e senha.'], 400);
    }

    $query = ['username' => $username, 'password' => $password];
    if ($action !== '') {
        $query['action'] = $action;
    }
    foreach ($params as $key => $value) {
        if ($value === null || $value === '') {
            continue;
        }
        if (!is_scalar($value)) {
            continue;
        }
        $query[(string) $key] = (string) $value;
    }

    $url = $server . '/player_api.php?' . http_build_query($query);
    streamApiResponse($url, $config);
}

/**
 * Repassa a resposta do Xtream em fluxo, sem bufferizar.
 *
 * O catálogo de filmes de um provedor grande passa de 30 MB; carregar isso
 * inteiro na memória do PHP estourava o memory_limit padrão de 64M. Aqui a
 * resposta sai em blocos conforme chega, com o mesmo status/content-type.
 */
function streamApiResponse(string $url, array $config): void
{
    while (ob_get_level() > 0) {
        ob_end_flush();
    }

    $userAgent = (string) ($config['user_agent'] ?? '');
    $timeout = (float) ($config['timeout'] ?? 20);

    if (!hasCurl()) {
        streamApiWithStreams($url, $timeout, $userAgent);
    }

    $seconds = (int) max(1, min(120, $timeout));
    $ch = curl_init($url);
    if ($ch === false) {
        respondJson(['ok' => false, 'error' => 'Não foi possível iniciar a requisição.'], 500);
    }

    $headers = [];
    $sent = false;

    curl_setopt_array($ch, [
        CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_MAXREDIRS => 5,
        CURLOPT_CONNECTTIMEOUT => min(10, $seconds),
        CURLOPT_TIMEOUT => $seconds,
        CURLOPT_BUFFERSIZE => 65536,
        CURLOPT_ENCODING => '',
        CURLOPT_USERAGENT => $userAgent,
        CURLOPT_HTTPHEADER => ['Accept: application/json, text/plain, */*'],
    ]);

    curl_setopt(
        $ch,
        CURLOPT_HEADERFUNCTION,
        static function ($handle, string $line) use (&$headers): int {
            if (preg_match('#^HTTP/\S+\s+(\d{3})#', $line, $match) === 1) {
                $headers = ['status' => (int) $match[1]];
            }
            return strlen($line);
        }
    );

    curl_setopt(
        $ch,
        CURLOPT_WRITEFUNCTION,
        static function ($handle, string $chunk) use (&$headers, &$sent): int {
            if (!$sent) {
                $sent = true;
                emitApiHeaders($headers);
            }
            echo $chunk;
            flush();
            return strlen($chunk);
        }
    );

    curl_exec($ch);
    $error = curl_error($ch);
    curl_close($ch);

    if (!$sent) {
        respondJson(
            ['ok' => false, 'error' => 'Falha ao contactar o servidor: ' . ($error !== '' ? $error : 'sem resposta')],
            502
        );
    }

    exit;
}

function emitApiHeaders(array $headers): void
{
    if (headers_sent()) {
        return;
    }

    $status = (int) ($headers['status'] ?? 200);
    http_response_code($status > 0 ? $status : 200);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
}

/** Mesma ideia do streamApiResponse, para hospedagens sem cURL. */
function streamApiWithStreams(string $url, float $timeout, string $userAgent): void
{
    $context = streamContext(
        (int) max(1, min(120, $timeout)),
        $userAgent,
        ['Accept: application/json, text/plain, */*']
    );

    $handle = @fopen($url, 'rb', false, $context);
    if ($handle === false) {
        respondJson(
            ['ok' => false, 'error' => 'Falha ao contactar o servidor: habilite a extensão cURL ou allow_url_fopen.'],
            502
        );
    }

    $meta = stream_get_meta_data($handle);
    $headers = [];
    if (isset($meta['wrapper_data']) && is_array($meta['wrapper_data'])) {
        foreach ($meta['wrapper_data'] as $line) {
            if (preg_match('#^HTTP/\S+\s+(\d{3})#', $line, $match) === 1) {
                $headers = ['status' => (int) $match[1]];
            }
        }
    }

    emitApiHeaders($headers);

    while (!feof($handle)) {
        $chunk = fread($handle, 65536);
        if ($chunk === false) {
            break;
        }
        if ($chunk === '') {
            continue;
        }
        echo $chunk;
        flush();
    }

    fclose($handle);
    exit;
}

// ---------------------------------------------------------------------------
// Proxy de mídia
// ---------------------------------------------------------------------------
function handleProxy(array $config): void
{
    $encoded = isset($_GET['u']) ? (string) $_GET['u'] : '';
    $url = base64UrlDecode($encoded);

    if ($url === '' || !preg_match('#^https?://#i', $url)) {
        respondJson(['ok' => false, 'error' => 'URL de mídia inválida.'], 400);
    }
    if (!hostAllowed($url, $config)) {
        respondJson(['ok' => false, 'error' => 'Host não permitido pela configuração.'], 403);
    }

    $path = (string) (parse_url($url, PHP_URL_PATH) ?? '');
    $isPlaylist = (bool) preg_match('#\.m3u8?$#i', $path);

    if ($isPlaylist) {
        proxyPlaylist($url, $config);
    }

    proxyStream($url, $config);
}

function proxyPlaylist(string $url, array $config): void
{
    [$status, $body] = httpGet($url, (float) ($config['timeout'] ?? 20), (string) ($config['user_agent'] ?? ''));

    if ($status >= 400) {
        respondJson(
            ['ok' => false, 'error' => 'Servidor respondeu HTTP ' . $status . ' para a playlist.'],
            502
        );
    }

    // Alguns provedores devolvem a playlist como text/plain; o conteúdo manda.
    $rewritten = rewritePlaylist($body, $url);

    if (!headers_sent()) {
        http_response_code(200);
        header('Content-Type: application/vnd.apple.mpegurl');
        header('Cache-Control: no-store');
        header('Access-Control-Allow-Origin: *');
    }
    echo $rewritten;
    exit;
}

/** Reescreve todas as URIs da playlist para passarem pelo proxy. */
function rewritePlaylist(string $body, string $baseUrl): string
{
    // Alguns provedores gravam a playlist com BOM; sem isso a primeira linha
    // (#EXTM3U) seria interpretada como uma URI de segmento.
    $body = preg_replace('/^\xEF\xBB\xBF/', '', $body) ?? $body;

    $lines = preg_split("/\r\n|\n|\r/", $body);
    if ($lines === false) {
        return $body;
    }

    $result = [];
    foreach ($lines as $line) {
        $trimmed = trim($line);
        $trimmed = preg_replace('/^\xEF\xBB\xBF/', '', $trimmed) ?? $trimmed;

        if ($trimmed === '') {
            $result[] = '';
            continue;
        }

        if ($trimmed[0] === '#') {
            $result[] = preg_replace_callback(
                '/URI="([^"]+)"/',
                static fn (array $match): string => 'URI="' . proxyUrl(resolveUrl($match[1], $baseUrl)) . '"',
                $line
            ) ?? $line;
            continue;
        }

        $result[] = proxyUrl(resolveUrl($trimmed, $baseUrl));
    }

    return implode("\n", $result);
}

/**
 * Transmite o conteúdo binário (segmento ou stream contínuo) sem bufferizar.
 */
function proxyStream(string $url, array $config): void
{
    while (ob_get_level() > 0) {
        ob_end_flush();
    }

    $userAgent = (string) ($config['user_agent'] ?? '');
    $range = $_SERVER['HTTP_RANGE'] ?? '';
    $range = is_string($range) ? $range : '';

    if (!hasCurl()) {
        proxyStreamWithStreams($url, $userAgent, $range);
    }

    $ch = curl_init($url);
    if ($ch === false) {
        respondJson(['ok' => false, 'error' => 'Não foi possível iniciar a requisição.'], 500);
    }

    $headers = [];
    $sent = false;

    curl_setopt_array($ch, [
        CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_MAXREDIRS => 5,
        CURLOPT_CONNECTTIMEOUT => 15,
        // 0 = sem limite: transmissão ao vivo não termina.
        CURLOPT_TIMEOUT => 0,
        CURLOPT_LOW_SPEED_LIMIT => 1,
        CURLOPT_LOW_SPEED_TIME => 45,
        CURLOPT_BUFFERSIZE => 65536,
        CURLOPT_ENCODING => '',
        CURLOPT_USERAGENT => $userAgent,
    ]);

    if ($range !== '') {
        curl_setopt($ch, CURLOPT_HTTPHEADER, ['Range: ' . $range]);
    }

    curl_setopt(
        $ch,
        CURLOPT_HEADERFUNCTION,
        static function ($handle, string $line) use (&$headers): int {
            $length = strlen($line);
            if (preg_match('#^HTTP/\S+\s+(\d{3})#', $line, $match) === 1) {
                $headers = ['status' => (int) $match[1]];
                return $length;
            }
            $position = strpos($line, ':');
            if ($position !== false) {
                $headers[strtolower(trim(substr($line, 0, $position)))] = trim(substr($line, $position + 1));
            }
            return $length;
        }
    );

    curl_setopt(
        $ch,
        CURLOPT_WRITEFUNCTION,
        static function ($handle, string $chunk) use (&$headers, &$sent): int {
            if (!$sent) {
                $sent = true;
                emitStreamHeaders($headers);
            }
            echo $chunk;
            flush();
            return strlen($chunk);
        }
    );

    curl_exec($ch);
    $error = curl_error($ch);
    curl_close($ch);

    // Nada foi enviado: a conexão com o provedor falhou antes do primeiro byte.
    if (!$sent) {
        respondJson(
            ['ok' => false, 'error' => 'Falha ao abrir a mídia: ' . ($error !== '' ? $error : 'sem resposta')],
            502
        );
    }

    exit;
}

/**
 * Alternativa sem cURL: transmite com fopen(). Funciona em hospedagens onde a
 * extensão cURL está desabilitada, ao custo de não repassar alguns cabeçalhos.
 */
function proxyStreamWithStreams(string $url, string $userAgent, string $range): void
{
    $extra = ['Accept: */*'];
    if ($range !== '') {
        $extra[] = 'Range: ' . $range;
    }

    $handle = @fopen($url, 'rb', false, streamContext(30, $userAgent, $extra));
    if ($handle === false) {
        respondJson(
            ['ok' => false, 'error' => 'Falha ao abrir a mídia: cURL indisponível e a abertura por streams também falhou.'],
            502
        );
    }

    $meta = stream_get_meta_data($handle);
    $headers = [];
    if (isset($meta['wrapper_data']) && is_array($meta['wrapper_data'])) {
        foreach ($meta['wrapper_data'] as $line) {
            if (preg_match('#^HTTP/\S+\s+(\d{3})#', $line, $match) === 1) {
                $headers = ['status' => (int) $match[1]];
                continue;
            }
            $position = strpos($line, ':');
            if ($position !== false) {
                $headers[strtolower(trim(substr($line, 0, $position)))] = trim(substr($line, $position + 1));
            }
        }
    }

    emitStreamHeaders($headers);

    while (!feof($handle)) {
        $chunk = fread($handle, 65536);
        if ($chunk === false) {
            break;
        }
        if ($chunk === '') {
            continue;
        }
        echo $chunk;
        flush();
    }

    fclose($handle);
    exit;
}

function emitStreamHeaders(array $headers): void
{
    if (headers_sent()) {
        return;
    }

    $status = (int) ($headers['status'] ?? 200);
    http_response_code($status > 0 ? $status : 200);

    $type = (string) ($headers['content-type'] ?? '');
    if ($type === '' || stripos($type, 'text/html') !== false) {
        $type = 'application/octet-stream';
    }

    header('Content-Type: ' . $type);
    header('Access-Control-Allow-Origin: *');
    header('Cache-Control: no-store');
    header('X-Accel-Buffering: no');

    if (!empty($headers['content-range'])) {
        header('Content-Range: ' . $headers['content-range']);
    }
    if (!empty($headers['accept-ranges'])) {
        header('Accept-Ranges: ' . $headers['accept-ranges']);
    }
    if (!empty($headers['content-length']) && $status === 200) {
        header('Content-Length: ' . $headers['content-length']);
    }
}

// ---------------------------------------------------------------------------
// Utilitários
// ---------------------------------------------------------------------------

function respondJson(array $payload, int $status = 200): void
{
    if (!headers_sent()) {
        http_response_code($status);
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
        header('X-Content-Type-Options: nosniff');
    }
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

/** @return array{0:int, 1:string} status e corpo */
function httpGet(string $url, float $timeout, string $userAgent): array
{
    $seconds = (int) max(1, min(60, $timeout));

    if (!hasCurl()) {
        return httpGetWithStreams($url, $seconds, $userAgent);
    }

    $ch = curl_init($url);
    if ($ch === false) {
        respondJson(['ok' => false, 'error' => 'Não foi possível iniciar a requisição.'], 500);
    }

    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_MAXREDIRS => 5,
        CURLOPT_CONNECTTIMEOUT => min(10, $seconds),
        CURLOPT_TIMEOUT => $seconds,
        CURLOPT_USERAGENT => $userAgent,
        CURLOPT_SSL_VERIFYPEER => true,
        CURLOPT_SSL_VERIFYHOST => 2,
        CURLOPT_ENCODING => '',
        CURLOPT_HTTPHEADER => ['Accept: application/json, text/plain, */*'],
    ]);

    $body = curl_exec($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    $error = curl_error($ch);
    curl_close($ch);

    if ($body === false) {
        respondJson(['ok' => false, 'error' => 'Falha ao contactar o servidor: ' . $error], 502);
    }

    return [$status > 0 ? $status : 502, (string) $body];
}

/** @return array{0:int, 1:string} status e corpo */
function httpGetWithStreams(string $url, int $timeout, string $userAgent): array
{
    $context = streamContext($timeout, $userAgent, ['Accept: application/json, text/plain, */*']);
    $body = @file_get_contents($url, false, $context);

    $status = 502;
    foreach ($http_response_header ?? [] as $line) {
        if (preg_match('#^HTTP/\S+\s+(\d{3})#', $line, $match) === 1) {
            $status = (int) $match[1];
        }
    }

    if ($body === false) {
        respondJson(
            [
                'ok' => false,
                'error' => 'Falha ao contactar o servidor: habilite a extensão cURL (recomendado) ou allow_url_fopen no PHP.'
            ],
            502
        );
    }

    return [$status, (string) $body];
}

function hasCurl(): bool
{
    return function_exists('curl_init');
}

/** @param string[] $headers */
function streamContext(int $timeout, string $userAgent, array $headers)
{
    if ($userAgent !== '') {
        $headers[] = 'User-Agent: ' . $userAgent;
    }

    return stream_context_create([
        'http' => [
            'method' => 'GET',
            'timeout' => $timeout,
            'ignore_errors' => true,
            'follow_location' => 1,
            'max_redirects' => 5,
            'protocol_version' => 1.1,
            'header' => implode("\r\n", $headers),
        ],
        'ssl' => [
            'verify_peer' => true,
            'verify_peer_name' => true,
        ],
    ]);
}

function normalizeServer(string $input): ?string
{
    $value = trim($input);
    if ($value === '') {
        return null;
    }

    if (!preg_match('#^https?://#i', $value)) {
        $value = 'http://' . $value;
    }

    $parts = parse_url($value);
    if ($parts === false || empty($parts['host'])) {
        return null;
    }

    $scheme = strtolower((string) ($parts['scheme'] ?? ''));
    if ($scheme !== 'http' && $scheme !== 'https') {
        return null;
    }

    $server = $scheme . '://' . $parts['host'];
    if (!empty($parts['port'])) {
        $server .= ':' . (int) $parts['port'];
    }
    if (!empty($parts['path'])) {
        $server .= rtrim((string) $parts['path'], '/');
    }

    return $server;
}

function hostAllowed(string $url, array $config): bool
{
    $hosts = $config['allowed_hosts'] ?? [];
    if (!is_array($hosts) || $hosts === []) {
        return true;
    }

    $host = strtolower((string) (parse_url($url, PHP_URL_HOST) ?? ''));
    if ($host === '') {
        return false;
    }

    if (defined('VL_MEDIA_HOSTS') && in_array($host, VL_MEDIA_HOSTS, true)) {
        return true;
    }

    foreach ($hosts as $allowed) {
        if ($host === strtolower(trim((string) $allowed))) {
            return true;
        }
    }

    return false;
}

function resolveUrl(string $reference, string $baseUrl): string
{
    if (preg_match('#^https?://#i', $reference)) {
        return $reference;
    }

    $parts = parse_url($baseUrl);
    if ($parts === false) {
        return $reference;
    }

    $scheme = strtolower((string) ($parts['scheme'] ?? 'http'));
    $host = (string) ($parts['host'] ?? '');
    $port = isset($parts['port']) ? ':' . (int) $parts['port'] : '';
    $origin = $scheme . '://' . $host . $port;

    if (str_starts_with($reference, '//')) {
        return $scheme . ':' . $reference;
    }
    if (str_starts_with($reference, '/')) {
        return $origin . $reference;
    }

    $path = (string) ($parts['path'] ?? '/');
    $slash = strrpos($path, '/');
    $base = $slash === false ? '/' : substr($path, 0, $slash + 1);

    return $origin . collapsePath($base . $reference);
}

/** Resolve ".." e "." de um caminho absoluto, preservando a query string. */
function collapsePath(string $path): string
{
    $query = '';
    $position = strpos($path, '?');
    if ($position !== false) {
        $query = substr($path, $position);
        $path = substr($path, 0, $position);
    }

    $segments = [];
    foreach (explode('/', $path) as $segment) {
        if ($segment === '' || $segment === '.') {
            continue;
        }
        if ($segment === '..') {
            array_pop($segments);
            continue;
        }
        $segments[] = $segment;
    }

    return '/' . implode('/', $segments) . $query;
}

function proxyUrl(string $target): string
{
    return 'api.php?a=proxy&u=' . base64UrlEncode($target);
}

function base64UrlEncode(string $value): string
{
    return rtrim(strtr(base64_encode($value), '+/', '-_'), '=');
}

function base64UrlDecode(string $value): string
{
    if ($value === '') {
        return '';
    }

    $decoded = base64_decode(strtr($value, '-_', '+/'), true);
    return $decoded === false ? '' : $decoded;
}
