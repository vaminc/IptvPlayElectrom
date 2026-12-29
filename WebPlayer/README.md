# IptvPlayElectrom — WebPlayer

Versão **web** do player: roda em qualquer navegador moderno, servida por Apache/Nginx + PHP, sem instalar nada no cliente. É o mesmo catálogo, EPG e layout do app desktop, com dois apoios novos:

O login oferece **Xtream Codes** (catálogo completo) ou **VeloTv** (canais ao vivo, filmes e séries, sessão de convidado automática, sem conta Xtream).

- **`api.php`** — faz o papel do processo principal do Electron: repassa as chamadas ao `player_api.php` do Xtream (contornando o CORS) e, opcionalmente, faz proxy das playlists/segmentos de vídeo.
- **`localStorage`** — guarda o "Lembrar-me" (no desktop era o `safeStorage`/DPAPI).

O mesmo build também alimenta o app Android em [`../android/`](../android/README.md): o APK embute
`dist/index.html`, `favicon.svg` e `assets/**` e troca o PHP por um backend Java local (web e APK
convivem no repositório).

---

## Estrutura

```
WebPlayer/
  public/               # copiado como está para dist/ no build
    api.php             # backend: a=config | a=api | a=proxy | a=veloplay
    veloplay.php        # coleta isolada do catálogo VeloTv (chamado por a=veloplay)
    config.php          # configuração (proxy de streams, hosts, timeout)
    .htaccess           # cache e cabeçalhos (Apache, opcional)
  src/
    services/api.ts     # ponte HTTP com o api.php
    services/xtream.ts  # cliente Xtream (mesmo contrato Result<T> do desktop)
    services/veloplay.ts # cliente local do catálogo VeloTv
    services/source.ts  # fonte escolhida no localStorage
    screens/ components/ context/ hooks/ styles/ shared/
  index.html
  vite.config.ts
  tsconfig.json
  package.json
```

Diferenças em relação ao app desktop:

| Desktop (Electron) | WebPlayer |
|---|---|
| IPC + processo principal | `fetch` para `api.php` |
| Janela sem moldura, botões minimizar/maximizar | Barra do navegador comum |
| `safeStorage` (DPAPI) para a senha | `localStorage` (texto simples) |
| Player externo mpv/VLC | Não se aplica |
| Tela cheia pela janela do sistema | Fullscreen API (`requestFullscreen`) |
| Fonte Xtream Codes | Fonte Xtream Codes ou VeloTv (ao vivo, filmes e séries) |

---

## Requisitos

- **PHP 8.0+**. A extensão **cURL** é o caminho normal (vem habilitada no Laragon e na maioria das hospedagens). Se ela não existir, o `api.php` cai automaticamente para `fopen`/`allow_url_fopen` — funciona, mas sem repasse de `Range` e com menos controle de timeout.
- Para desenvolver: **Node.js 18+**.

---

## Rodar localmente (Laragon)

O `api.php` precisa de PHP, então o teste real é sempre servindo a pasta `dist/`:

```powershell
cd WebPlayer
npm install
npm run build
```

Depois abra no navegador o endereço onde o Laragon publica esta pasta, por exemplo:

```
http://webplayer.test/WebPlayer/dist/
```

Funciona tanto na raiz de um vhost quanto em subpasta (o build usa caminhos relativos). Se preferir um vhost próprio, aponte o DocumentRoot para `WebPlayer\dist` e o endereço fica `http://webplayer.test/`.

### Desenvolvimento com HMR

```powershell
cd WebPlayer
npm install
npm run build                       # uma vez, para gerar api.php dentro de dist/
$env:WEBPLAYER_API = 'http://webplayer.test/WebPlayer/dist'
npm run dev                         # http://localhost:5174
```

O Vite faz proxy de `/api.php` para o endereço em `WEBPLAYER_API`, então você edita o React com HMR e continua falando com o backend PHP.

---

## Publicar na VPS

1. `npm run build` na sua máquina.
2. Envie **todo o conteúdo de `dist/`** para o diretório público do site
   (`public_html`, `www`, etc.).
3. Confira que `api.php` está executando (abra `.../api.php?a=config`; deve devolver
   `{"ok":true,"data":{"proxyStreams":true,"version":"0.1.0"}}`).
4. Use **HTTPS**: as URLs de stream do Xtream carregam usuário e senha.

Não é preciso Node.js na VPS — só PHP.

---

## Configuração (`config.php`)

| Chave | Padrão | O que faz |
|---|---|---|
| `proxy_streams` | `true` | Passa playlists e segmentos pelo seu servidor, resolvendo o CORS do player. Desligue se o provedor já mandar CORS. |
| `allowed_hosts` | `[]` (qualquer) | Lista de hosts que o proxy pode acessar. **Preencha em VPS pública.** |
| `timeout` | `20` | Tempo máximo das chamadas à API do Xtream, em segundos. |
| `user_agent` | `IPTV-Electrom-Web/0.1` | User-Agent enviado ao provedor. |

> **Banda:** com `proxy_streams` ligado, todo o vídeo passa pela VPS. Para uma
> audiência pequena é tranquilo; para muitas pessoas simultâneas, prefira desligar
> e usar um provedor que envie CORS.
>
> **Segurança:** com `allowed_hosts` vazio, o `api.php` é um proxy aberto para
> qualquer URL da internet. Em servidor público, preencha a lista e/ou proteja a
> pasta com autenticação HTTP.

---

## Fonte VeloTv (canais, filmes e séries)

Na tela de login, escolha a aba **VeloTv** e clique em **Entrar com VeloTv**. O
WebPlayer cria uma sessão de aparelho convidado automaticamente, sem usuário, senha ou servidor
Xtream.

- O nome exibido é **VeloTv**; os identificadores internos (`veloplay`, `loginVeloPlay` e
  `a=veloplay`) foram mantidos para manter compatibilidade com a API e os dados salvos.
- O frontend chama `POST api.php?a=veloplay` com `action` igual a `live` (padrão), `vod`,
  `vod_info`, `vod_url`, `series_info` ou `series_url`. As respostas seguem os mesmos formatos
  (`Category`, `LiveStream`, `VodStream`, `VodDetails`, `SeriesItem`, `SeriesDetails`) do restante
  do player.
- O login grava a fonte e devolve a sessão sem carregar o catálogo; o ao vivo é buscado logo em
  seguida e o VOD só é solicitado quando o usuário abre **Filmes** ou **Séries**. As telas da
  biblioteca e as bibliotecas de player (`hls.js`/`mpegts.js`) são carregadas sob demanda.
- Toda a coleta fica isolada em `public/veloplay.php`: registro de aparelho, login com JWT,
  leitura de `stella/v1` (ao vivo) e `mar/v1` (filmes/séries) em `https://fastcdn.bond` e escolha
  da qualidade HLS.
- O catálogo VOD usa a árvore real de categorias de **Filmes** e **Séries** (filhos de
  `mar/v1/categories?pid=...`) e carrega até 500 itens por categoria via `assets?id=...`; cada
  item devolve `category_id` e `category_ids`. No teste foram **2.446 filmes em 6 categorias**
  e **1.613 séries em 6 categorias**. A API informa 169.740 registros brutos;
  a busca da interface é local sobre essa amostra. Cada temporada (`SEASON`) vira uma série com
  seus episódios (`children`), e o `playinfo` do episódio é consultado pelo ID do filho.
- O catálogo fica em cache por 5 minutos em `sys_get_temp_dir()`, sem armazenar token nem
  credenciais de convidado. Uma falha na atualização usa a última cópia válida.
- As chamadas ao provedor são paralelizadas com `curl_multi`: categorias + canais e as listas de
  canais por categoria (ao vivo), as 12 categorias de filmes/séries e os detalhes das temporadas
  de uma série. O cache quente do VOD responde em cerca de 0,1 s.
- Canais ao vivo vão direto ao CDN do provedor (que envia CORS `*`). Filmes e séries usam URLs
  assinadas em `cdncore.shop`, que não envia CORS; por isso o frontend sempre as entrega via
  `api.php?a=proxy`. O proxy reescreve a playlist e transmite os segmentos. O host fixo
  `cdncore.shop` continua liberado no proxy mesmo com `allowed_hosts` preenchido.
- O manifesto HLS ao vivo em `lm.edgecdn.cfd` é servido com cache de 4 h
  (`Cache-Control: public, max-age=14400`). O player acrescenta um `_cb` novo a cada requisição
  de playlist via `xhrSetup` do hls.js, somente para canais VeloTv ao vivo. Sem isso, a janela de
  20 s (5 segmentos de 4 s) congela e a reprodução para/reinicia depois dos primeiros 20 s; VOD e
  URLs com query/assinatura permanecem intactos.
- Este modo não oferece EPG. Os endpoints VeloTv são de terceiros e podem mudar sem aviso.

---

## Como a mídia chega ao navegador

```
navegador ──POST api.php?a=api──▶ PHP ──▶ player_api.php (Xtream)
navegador ──GET  api.php?a=proxy&u=…──▶ PHP ──▶ playlist/segmento
navegador ──POST api.php?a=veloplay──▶ PHP ──▶ fastcdn.bond (catálogo VeloTv)
navegador ──GET  api.php?a=proxy&u=…──▶ PHP ──▶ HLS de filme/série (cdncore.shop)
```

No modo proxy, as playlists `.m3u8` são reescritas linha a linha: cada segmento,
chave (`#EXT-X-KEY`) e variante (`#EXT-X-STREAM-INF`) passa a apontar para o
`api.php`, que transmite o conteúdo binário sem bufferizar (suporta transmissão
contínua e `Range` para VOD).

---

## Desempenho e carregamento sob demanda

O login não baixa mais o player nem o catálogo de filmes/séries antecipadamente:

- `hls.js` e `mpegts.js` são importados dinamicamente no efeito de reprodução; vídeo nativo não
  carrega nenhuma das duas bibliotecas.
- As telas `MoviesScreen` e `SeriesScreen` são chunks separados (`React.lazy`) e só são baixadas
  ao abrir a aba correspondente.
- O `ContentProvider` carrega apenas o ao vivo no login. `ensureLibrary()` busca o VOD na
  primeira abertura de Filmes/Séries, mantém o catálogo em memória e expõe `libraryLoading`
  para o estado de carregamento. `refresh('live')` e `refresh('library')` atualizam somente o
  escopo da aba ativa.
- As imagens usam `loading="lazy"` e `decoding="async"`; o `favicon.svg` evita o 404 do
  `favicon.ico`.

### Chunks do build atual

| Arquivo (hash muda a cada build) | Tamanho | Gzip aproximado (Vite) |
|---|---:|---:|
| `index-*.js` (entrada) | 193.707 B | 61,07 kB |
| `hls-*.js` | 599.033 B | 187,04 kB |
| `mpegts-*.js` | 276.959 B | 64,23 kB |
| `MoviesScreen-*.js` | 4.804 B | 1,79 kB |
| `SeriesScreen-*.js` | 5.916 B | 2,21 kB |
| `FullPlayer-*.js` | 7.459 B | 2,90 kB |
| `index-*.css` | 32.007 B | 6,34 kB |

O `hls` só é baixado ao reproduzir; o `mpegts` só é baixado para streams `.ts`/MPEG-TS. Nos
testes de filmes e séries (HLS) apenas o chunk `hls` foi solicitado.

### Medições de referência

Quetta 156.2.2.8, janela 1440×900 (viewport 1366×651), cache do navegador desabilitado e cache
PHP frio (28/12/2026). Os tempos do provedor variam entre execuções; os tamanhos de transferência
abaixo são da rodada final com gzip ativo:

| Métrica | Antes | Depois |
|---|---:|---:|
| JS inicial da página | 1.080.976 B | **193.707 B** (‑82%) |
| JS inicial transferido | 1.080.976 B sem compressão | **61,07 kB com gzip** (estimativa do Vite) |
| CSS inicial transferido | 29.063 B sem compressão | **6,34 kB com gzip** (estimativa do Vite) |
| Login VeloTv até os 326 canais (ao vivo frio) | 9.576 ms | **3,2–4,1 s** em duas rodadas |
| Catálogo ao vivo transferido (API) | 114.201 B sem compressão | **12.060 B com gzip** |
| Catálogo VOD antes de abrir Filmes/Séries | baixado no login (~1,29 MB) | **não é baixado** |
| Catálogo VOD transferido | 1.287.757 B sem compressão, baixado no login | **191.118 B com gzip**, só ao abrir Filmes/Séries |
| Primeira abertura de Filmes (VOD frio) | montagem PHP em série (~16 s) | **4,5–5,5 s** até exibir 2.446 filmes |
| Aba Séries com VOD em memória | 103 ms (dados já carregados) | **124–158 ms**, já em uma categoria de séries (432 séries) |
| `favicon` | 404 | **200** (272 B gzip) |
| Erros HTTP, de console ou exceções | 404 do favicon | **nenhum** |

O player HLS foi carregado somente ao clicar em **Assistir** (chunk de 599.033 B, servido com
gzip) e o filme reproduziu em HLS (`readyState` 4; na captura final o player estava em 46,77 s,
sem erro). Abrir um filme já com o VOD em memória ainda depende das chamadas de
`vod_info`/`vod_url` ao provedor (cerca de 2–3 s cada uma).

### Compressão HTTP e cache

O `.htaccess` ativa `mod_deflate` para HTML, texto, CSS, JavaScript (`text/javascript` e
`application/javascript`), JSON e SVG. Para assets com hash, `mod_expires` e
`Cache-Control: public, max-age=2592000, immutable` valem 30 dias; o HTML recebe `no-cache`.
As respostas de `api.php` já vêm com `Cache-Control: no-store`.

No Apache do Laragon usado nesta auditoria, `mod_deflate` e `mod_expires` estavam comentados no
`httpd.conf`. Eles foram habilitados, o Apache foi reiniciado e os cabeçalhos foram conferidos.
Também foi corrigido o tipo `text/javascript`, que antes não estava coberto pelas regras.
Para produção em Apache, carregue os dois módulos e permita as diretivas no `.htaccess`
(`AllowOverride FileInfo` ou `All`); em Nginx, configure gzip/brotli e cache equivalentes para
os assets com hash. Tamanhos do build atual: JS inicial 193.707 B (61,07 kB no gzip do Vite), CSS
32.007 B (6,34 kB), favicon 436 B → 272 B, ao vivo 114.201 B → 12.060 B e VOD 1.287.757 B →
191.118 B.

---

## Favoritos (Filmes e Séries)

- Cada card de filme/série tem um coração no canto superior esquerdo; o canto superior direito exibe
  a nota com ★ (por exemplo, ★ 7.1). O coração do card não entra na ordem de tabulação/D-pad; o botão
  “Favoritar”/“Favoritado” no detalhe é focável.
- A barra lateral de Filmes/Séries ganhou a entrada **Favoritos**, com contagem própria. Ela funciona
  junto com a busca e não interfere nas categorias normais.
- Os favoritos são salvos por fonte e tipo em `localStorage`, nas chaves
  `iptv-electrom.web.favorites.v1.<fonte>.movies` e `...series`. Eles persistem após recarregar a
  página e são independentes entre Filmes e Séries.

---

## Modo TV (app Android)

O WebPlayer web e o app Electron não ativam este modo. O app Android o ativa em aparelhos com
`FEATURE_LEANBACK` ou sem touchscreen (foi o caso do HY320, Android 13, WebView 131).

- O app adiciona `html.iptv-tv-mode` e injeta `/iptv-tv.js`. O CSS mostra o botão `.tv-playpause`
  no player e mantém o cabeçalho visível; o aro de foco usa `.tv-focus-ring`.
- O script foca automaticamente o primeiro canal/pôster depois de abrir ou trocar de aba, mantém o
  foco no chevron ao recolher/expandir os painéis e move o foco para “Assistir” no detalhe (quando
  o botão está habilitado) e para play/pause no overlay. Back fecha o overlay/detalhe e devolve o
  foco ao elemento anterior.
- Os buscadores participam do D-pad: recebem foco em somente-leitura (o teclado virtual não abre
  sozinho), o OK abre o teclado para editar e, fora de edição, as setas saem do campo. No Ao vivo,
  as regras do cabeçalho (chevrons, buscas, Atualizar) estão documentadas em
  [android/README.md](../android/README.md).
- O `MainActivity` intercepta `Menu`/`MediaPlayPause` e pausa/retoma o vídeo atual com Toast.
  A navegação por D-pad, o play/pause e o fullscreen CSS foram testados no HY320; detalhes em
  [android/README.md](../android/README.md).

Em celulares/tablets (fora do modo TV), o app Android injeta ainda `/iptv-compact.css`, um asset
próprio do APK que reduz topbar, rodapé, cabeçalhos, categorias, canais, busca, player e EPG. Esse
CSS não faz parte do build web nem do app desktop.

Em modo TV, a grade de Filmes/Séries do APK também usa 5 cards por linha (regra
`html.iptv-tv-mode .poster-grid-rows` em `src/styles/library.css`); o restante do layout de TV não
recebe o CSS compacto.

---

## Problemas comuns

| Sintoma | Causa provável |
|---|---|
| "Não foi possível contactar o api.php" | `api.php` não está na mesma pasta do `index.html`, ou o PHP não está executando. |
| Login funciona, vídeo não abre | CORS do provedor; ligue `proxy_streams`. |
| Vídeo abre e trava em CDN diferente | Playlist em host não coberto; adicione o host em `allowed_hosts` ou mantenha o proxy ligado. |
| "Resposta do servidor não é um JSON válido" | O provedor devolveu HTML (erro 500/404); verifique a URL do servidor. |
| HTTP 502 com "habilite a extensão cURL" | Sem cURL e sem `allow_url_fopen`; habilite um dos dois no PHP. |
| Tela de login aparece a cada recarregamento | O navegador está bloqueando `localStorage` (modo privado). |
| Canal ao vivo para ou reinicia depois de ~20 s | O manifesto HLS ao vivo está sendo servido de cache longo no CDN; o player precisa renovar o `_cb` a cada requisição de playlist. |
| Categoria Xtream fica vazia e só “Todos os canais” funciona | Alguns provedores enviam `category_ids` como números (`[2579]`). O cliente Xtream normaliza os IDs para texto antes do filtro (`src/services/xtream.ts`). |
| Lista de categorias começa no meio e “Todos os canais” fica inacessível | O WebView Android Chromium 110 posiciona `justify-content: safe center` com o topo fora da área rolável; o `.category-list` passou a usar `flex-start`. |

---

## Limitações

- Codecs continuam dependendo do navegador: HEVC e áudio AC3 podem não tocar (mesma limitação do app desktop).
- HLS ao vivo usa `hls.js`; streams TS usam `mpegts.js`. As duas bibliotecas são carregadas sob
  demanda; formatos nativos vão direto ao `<video>`.
- Em WebViews Android (User-Agent com `wv`), o botão de tela cheia do player usa o modo
  `is-pseudo-fullscreen` do próprio `MediaPlayer`: uma classe CSS expande o player para a viewport e
  preserva os controles. É um fallback para WebViews em que a Fullscreen API recebe a página
  inteira em vez do elemento; Electron e navegadores desktop continuam usando a API nativa.
- Em aparelhos Android sem toque/leanback, o modo TV descrito acima altera a ordem de foco e os
  controles do player para o controle remoto. O layout continua sendo o do WebPlayer; não é um
  app Android TV nativo de loja.
- Não há suporte a múltiplos usuários/sessões — é um painel pessoal, não um serviço multiusuário.
- O login ainda aguarda a montagem do catálogo ao vivo no PHP (~3,2–4,1 s no teste) e o primeiro
  acesso a Filmes/Séries aguarda o VOD (~4,5–5,5 s com cache frio). O `.htaccess` só produz
  compressão e cache se o servidor tiver os módulos correspondentes habilitados.
- Em janelas com altura até 640 px, o login usa o modo compacto reduzindo tipografia,
  espaçamentos e controles, mas mantendo o split, o painel lateral e todos os elementos (inclusive
  a lista de passos do resumo VeloTv), evitando rolagem ao selecionar a fonte. Abaixo de 720 px de
  largura permanece o colapso móvel original para coluna única; em tamanhos mínimos extremos, a
  rolagem interna do cartão é o fallback.
