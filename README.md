<p align="center">
  <img src="docs/banner.png" alt="IptvPlayElectrom — player IPTV para Xtream Codes e VeloTv" width="100%">
</p>

<h1 align="center">IptvPlayElectrom</h1>

<p align="center">
  <strong>Seu IPTV ao vivo, filmes e séries — no desktop, no navegador e na TV.</strong><br>
  Electron · React + TypeScript · PHP · Android + Android TV
</p>

<p align="center">
  <a href="LICENSE">Licença GNU GPL v3</a> ·
  <a href="https://github.com/vaminc/IptvPlayElectrom/releases">Releases e downloads</a> ·
  <a href="https://github.com/vaminc/IptvPlayElectrom/issues">Issues</a>
</p>

> **Nome do projeto:** o repositório/projeto se chama **IptvPlayElectrom**. Os binários desta
> primeira release (0.1.0) ainda usam o nome interno anterior **IPTV Electrom** na janela, no
> launcher e nos arquivos de build — por isso esse nome aparece nas capturas abaixo.

## Visão geral

O IptvPlayElectrom é um player IPTV com suporte a **Xtream Codes** e **VeloTv**, reunindo três
frentes que compartilham o mesmo catálogo e layout:

- **Desktop (Electron)** — app para Windows x64 (código também preparado para macOS/Linux), com
  player integrado, EPG, favoritos, busca e player externo opcional (mpv/VLC).
- **WebPlayer (PHP + React)** — a mesma interface rodando no navegador, servida por Apache/Nginx
  + PHP. O PHP faz o papel do processo principal: repassa chamadas do Xtream, contorna o CORS e
  pode intermediar os streams.
- **Android / Android TV (Java + WebView)** — APK autossuficiente que embute o build do WebPlayer
  e um servidor HTTP local em Java. Em aparelhos com Android TV/leanback ou sem touchscreen o app
  ativa o **modo TV**, com foco automático e navegação dedicada pelo controle remoto (D-pad).

## Interface

As imagens abaixo são **ilustrações da interface com dados fictícios**: nenhum catálogo, canal,
título ou marca real é exibido. As de Android/TV mostram o layout do modo TV, com 5 cards por
linha; as de navegador mostram o WebPlayer com o layout de desktop.

| WebPlayer — Ao vivo | Android/TV — Ao vivo |
| --- | --- |
| <img src="docs/screenshots/web-live.png" alt="WebPlayer: canais ao vivo"> | <img src="docs/screenshots/tv-live.png" alt="Android TV: canais ao vivo"> |
| **WebPlayer — Filmes** | **Android/TV — Filmes e favoritos** |
| <img src="docs/screenshots/web-movies.png" alt="WebPlayer: grade de filmes"> | <img src="docs/screenshots/tv-movies.png" alt="Android TV: filmes com favoritos"> |
| **Android/TV — Séries** | |
| <img src="docs/screenshots/tv-series.png" alt="Android TV: séries"> | |

<p align="center"><img src="docs/logo.png" alt="Logotipo IptvPlayElectrom" width="72"></p>

## Funcionalidades

### Fontes e login

- **Xtream Codes**: validação de conta via <code>player_api.php</code>, com catálogo completo.
- **VeloTv**: canais ao vivo, filmes e séries com sessão de convidado automática (sem conta
  Xtream). O protocolo fica isolado em um módulo próprio por plataforma.
- **Lembrar-me**: no desktop as credenciais são guardadas com <code>safeStorage</code>
  (DPAPI no Windows); no WebPlayer, em <code>localStorage</code>. O APK mantém a sessão no
  armazenamento local do WebView.
- **Popover de usuário** no cabeçalho (dados da conta/servidor).

### Ao vivo

- Categorias com contagem de canais, busca local de categorias e canais.
- Lista de canais virtualizada, player HLS/MPEG-TS e EPG.
- EPG expansível em overlay translúcido sobre o player (50% inferior).
- Painéis de categorias e canais recolhíveis.
- Foco por D-pad no modo TV, com navegação dedicada entre os chevrons, os buscadores, o botão
  **Atualizar**, a primeira categoria e o primeiro canal. Os buscadores ficam navegáveis; **OK**
  abre o teclado para editar (o teclado virtual não abre sozinho ao receber o foco).

### Filmes e Séries

- Catálogo carregado sob demanda na primeira abertura da aba e mantido em memória.
- Filtro por categoria/categoria lateral e busca, sem refetch ao navegar.
- Grade responsiva: 7 cards por linha (desktop), 4 e 3 em telas menores; **5 cards por linha no
  APK** (layout compacto e modo TV).
- **Favoritos**: coração no canto superior esquerdo do card, botão **Favoritar/Favoritado** no
  detalhe, nota com estrela no canto superior direito (<code>★ 7.1</code>), filtro **Favoritos**
  na lateral com contagem própria. Salvos por fonte e por tipo (filmes/séries) localmente.
- Detalhe animado da direita para a esquerda; pôster fixo na tela de série (telas largas).
- Temporadas (<code>T:XX</code>) e episódios (<code>T:XX EP:XX | título</code>).

### Player

- **HLS** via <code>hls.js</code> e **MPEG-TS** via <code>mpegts.js</code>, importados sob
  demanda; formatos nativos usam <code>&lt;video&gt;</code>.
- Cabeçalho flutuante com auto-ocultar em filmes/séries.
- **Anterior/Próximo** episódio em séries.
- Volume pelo scroll do mouse (desktop), tela cheia e fallback para player externo (mpv/VLC).
- No modo TV: play/pause pelo controle remoto, estado do player preservado e tela cheia via CSS
  quando a Fullscreen API não se aplica ao elemento.

### WebPlayer

- <code>api.php</code>: repassa o <code>player_api.php</code> do Xtream (contorna o CORS) e pode
  intermediar playlists/segmentos por um proxy de mídia.
- <code>allowed_hosts</code> e <code>proxy_streams</code> configuráveis em
  <code>WebPlayer/public/config.php</code>.
- Chunks carregados sob demanda e cache em disco do catálogo VeloTv (sem gravar tokens/credenciais
  de convidados).
- O mesmo build gera <code>dist/</code>, usado no servidor web e embutido no APK.

### Android / Android TV

- Servidor HTTP local em Java com o mesmo contrato do WebPlayer, ligado somente a
  <code>127.0.0.1</code>; não precisa de PHP, Node.js ou servidor externo no aparelho.
- <code>minSdk 26</code> (Android 8.0), <code>targetSdk 35</code> (Android 15), assinatura v2.
- **Modo TV** automático em aparelhos com <code>FEATURE_LEANBACK</code> ou sem touchscreen:
  foco inicial no conteúdo, play/pause pelo controle, busca via D-pad e navegação por setas.
- Layout compacto para celulares/tablets, com 5 cards por linha e topo/rodapé reduzidos.

### Interface

- Tema escuro, layout responsivo e grades/lista virtualizadas para catálogos grandes.
- Cartão de login adaptável (80vw × 80vh no desktop) com modo compacto para janelas baixas.
- Sem banco de dados: catálogos em memória e preferências/sessão no armazenamento local.

## Linguagens e tecnologias

Medição aproximada por bytes dos fontes versionados (não inclui dependências, <code>dist/</code>,
<code>out/</code>, lockfiles, documentação nem imagens). A barra de linguagens do GitHub pode variar
um pouco porque usa o Linguist.

| Linguagem | Arquivos | Bytes | Linhas | Onde aparece |
| --- | ---: | ---: | ---: | --- |
| **TypeScript** | 82 | 328.607 | 9.594 | Electron (main/preload/renderer), React do WebPlayer, configs do Vite |
| **Java** | 8 | 141.286 | 3.409 | App Android: WebView, servidor local, proxy e VeloTv |
| **CSS** | 15 | 85.251 | 4.289 | Interface do desktop, WebPlayer e Android |
| **PHP** | 3 | 66.043 | 1.827 | WebPlayer: <code>api.php</code>, <code>veloplay.php</code>, <code>config.php</code> |
| **JavaScript** | 1 | 14.224 | 360 | <code>iptv-tv.js</code> (modo TV e D-pad) |
| **Kotlin DSL** | 3 | 2.793 | 92 | Scripts do Gradle Android |
| **Outros** (XML, HTML, Batch, configuração) | 11 | 8.185 | 199 | Recursos Android, HTML, wrapper e configuração |
| **Total** | **123** | **646.389** | **19.770** | |

### Outros

- **Stack principal**: Electron 33, React 18, Vite 5, TypeScript 5.7, electron-vite,
  electron-builder 25, <code>hls.js</code> e <code>mpegts.js</code>.
- **WebPlayer**: PHP 8 com cURL, React + Vite, <code>localStorage</code>; roda em Apache, Nginx ou
  servidor PHP.
- **Android**: Java, Android SDK, Gradle 8, WebView, servidor HTTP local e proxy de mídia.
- **Formato dos dados**: contratos TypeScript próprios para categorias, canais, filmes, séries,
  episódios e EPG; API Xtream e integração VeloTv isoladas por serviço.
- **Licença**: GNU GPL v3 (<code>GPL-3.0-only</code>), veja <a href="LICENSE">LICENSE</a>.
- **Autor**: <a href="https://github.com/vaminc">vaminc</a>.
- **Sem telemetria ou anúncios** no código do projeto. O app acessa apenas o servidor Xtream que
  você configurar e a integração VeloTv; as credenciais nunca são embutidas no repositório.

## Estrutura

~~~text
IptvPlayElectrom/
├── src/                 # Electron: main, preload e renderer (React + TypeScript)
├── WebPlayer/           # React + Vite + PHP (API, proxy, cache e build web)
├── android/             # App Android/TV: Java + WebView + servidor local
├── docs/                # Banner, logotipo e capturas de tela
├── LICENSE              # GNU General Public License v3.0
└── package.json
~~~

Os detalhes de cada frente estão em:
[WebPlayer/README.md](WebPlayer/README.md) e [android/README.md](android/README.md).

## Releases e downloads

Os binários ficam na aba **[Releases](https://github.com/vaminc/IptvPlayElectrom/releases)**.
Versão atual: **0.1.0**.

| Arquivo | Plataforma | Tamanho |
| --- | --- | ---: |
| [IptvPlayElectrom-0.1.0.apk](https://github.com/vaminc/IptvPlayElectrom/releases/download/v0.1.0/IptvPlayElectrom-0.1.0.apk) | Android 8+ / Android TV | 406.457 bytes |
| [IptvPlayElectrom-0.1.0-portable.exe](https://github.com/vaminc/IptvPlayElectrom/releases/download/v0.1.0/IptvPlayElectrom-0.1.0-portable.exe) | Windows x64 (portable) | 77.318.820 bytes |
| [IptvPlayElectrom-0.1.0-setup.exe](https://github.com/vaminc/IptvPlayElectrom/releases/download/v0.1.0/IptvPlayElectrom-0.1.0-setup.exe) | Windows x64 (instalador NSIS) | 88.618.306 bytes |
| [IptvPlayElectrom-0.1.0-webplayer.zip](https://github.com/vaminc/IptvPlayElectrom/releases/download/v0.1.0/IptvPlayElectrom-0.1.0-webplayer.zip) | WebPlayer (PHP) | 342.599 bytes |
| [SHA256SUMS.txt](https://github.com/vaminc/IptvPlayElectrom/releases/download/v0.1.0/SHA256SUMS.txt) | Checksums SHA-256 dos arquivos acima | — |

- **APK**: instale com <code>adb install -r IptvPlayElectrom-0.1.0.apk</code> ou copiando o
  arquivo para o aparelho. O aparelho precisa permitir fontes externas.
- **WebPlayer**: extraia o ZIP em uma pasta servida por Apache/Nginx com PHP e ajuste
  <code>config.php</code> (por exemplo <code>allowed_hosts</code>). Precisa de HTTPS para uso
  público.
- **Desktop**: o portable não exige instalação; o Setup instala o app. Os executáveis **não são
  assinados**, então o Windows/SmartScreen pode pedir confirmação.
- **Nome interno**: os binários desta versão ainda mostram **IPTV Electrom**; o projeto e os
  arquivos da release usam **IptvPlayElectrom**.
- Os arquivos de build (<code>dist/</code>, <code>out/</code>, <code>node_modules/</code>,
  <code>WebPlayer/dist/</code>, <code>android/app/build/</code>) não são versionados.

## Desenvolvimento

Requisitos gerais: **Node.js 18+** e **npm**. Para o Android: **JDK 21** e **Android SDK** com a
plataforma 35. Para o WebPlayer: **PHP 8** com cURL.

### Desktop (Electron)

~~~powershell
npm install
npm run dev          # desenvolvimento com HMR
npm run typecheck    # tipos do processo principal e do renderer
npm run build        # gera out/
npm run dist:win     # executa o build e empacota o portable em dist/
npx electron-builder --win nsis --publish never
~~~

O empacotamento Windows foi testado em Windows x64. O instalador NSIS e o portable são gerados em
<code>dist/</code>.

### WebPlayer (PHP + React)

~~~powershell
cd WebPlayer
npm install
npm run build        # gera dist/ com api.php, config.php e os assets
~~~

Sirva <code>WebPlayer/dist</code> com PHP. Para desenvolvimento com HMR, use <code>npm run dev</code>
e aponte <code>WEBPLAYER_API</code> para a URL pública do WebPlayer (veja o
[README do WebPlayer](WebPlayer/README.md)). Antes de publicar, revise
<code>WebPlayer/public/config.php</code>: ele é copiado para <code>dist/</code> no build.

### Android

~~~powershell
cd WebPlayer
npm install
npm run build
cd ../android
./gradlew.bat assembleRelease
~~~

O APK fica em <code>android/app/build/outputs/apk/release/app-release.apk</code>. Para assinar um
release, crie <code>android/keystore.properties</code> e o keystore correspondente localmente —
ambos estão no <code>.gitignore</code> e nunca devem ser enviados ao repositório. O keystore usado
no APK publicado nesta release não faz parte do projeto.

### Android — detalhes

- O app lê o build de <code>WebPlayer/dist</code>; gere-o antes de compilar o APK.
- O modo TV é ativado automaticamente em aparelhos com Android TV/leanback ou sem touchscreen; os
  botões de controle remoto (Menu, Play/Pause) pausam/retomam o vídeo.
- Compatível com Android 8.0+ (API 26) e WebView atualizado.
- Detalhes de arquitetura, testes e navegação D-pad: [android/README.md](android/README.md).

## Configuração e segurança

- **Credenciais nunca são embutidas no código**: a conta Xtream é informada pelo usuário na tela de
  login; o VeloTv usa sessão de convidado automática.
- No desktop, o “Lembrar-me” usa <code>safeStorage</code> (DPAPI no Windows). No WebPlayer, a senha
  lembrada fica em <code>localStorage</code> do navegador — evite computadores compartilhados.
- O servidor local do APK escuta apenas em <code>127.0.0.1</code> e usa um cookie de sessão
  <code>HttpOnly</code>/<code>SameSite=Strict</code>.
- <code>.env</code>, <code>keystore.properties</code>, <code>keystore/</code>, arquivos
  <code>*.keystore</code>/<code>*.jks</code>/<code>*.pem</code>/<code>*.key</code> e artefatos de
  build estão no <code>.gitignore</code>.
- Em servidor público, configure <code>allowed_hosts</code> no WebPlayer para evitar um proxy
  aberto e use HTTPS. As URLs de stream do Xtream carregam usuário e senha.

## Limitações e observações

- O Chromium não decodifica todos os codecs (por exemplo HEVC e áudio AC3); nesses casos use o
  player externo (mpv/VLC) no desktop.
- O modo VeloTv não oferece EPG; para EPG, use Xtream Codes.
- O primeiro carregamento de filmes/séries em servidores grandes pode demorar; as grades e a lista
  de canais são virtualizadas para manter a rolagem fluida.
- Os executáveis Windows não são assinados digitalmente; o Windows/SmartScreen pode pedir
  confirmação. O APK não é publicado na Play Store.
- Xtream Codes e VeloTv são serviços de terceiros; endpoints e formatos podem mudar sem aviso.

## Aviso legal

Este projeto **não fornece listas, servidores, credenciais nem conteúdo de mídia**. Ele é um
cliente/player que o usuário conecta às suas próprias fontes. Use somente em integrações com
conteúdo e serviços legalmente autorizados. Xtream Codes, VeloTv e demais marcas pertencem aos
seus respectivos donos; este projeto não tem vínculo com eles.

## Contribuindo

Sugestões, correções e melhorias são bem-vindas via
[Issues](https://github.com/vaminc/IptvPlayElectrom/issues) e pull requests. **Nunca** anexe
credenciais, playlists privadas, chaves de keystore ou dados pessoais em issues, commits ou
prints.

## Licença

Este projeto é distribuído sob a **GNU General Public License v3.0** — veja
[LICENSE](LICENSE). SPDX: <code>GPL-3.0-only</code>.

Copyright © 2026 vaminc e contribuidores.
