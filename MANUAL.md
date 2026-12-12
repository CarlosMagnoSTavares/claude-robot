# Manual do Claude Robot (pt-BR)

> Neste manual, `robot.example.com` é o endereço do **seu** relay (o domínio que você configurou no passo 1 do README, ou `claude-robot-relay.<seu-subdominio>.workers.dev`).

Este é o guia de uso do dia a dia: como ligar o robô, conectar no Wi-Fi e brincar com ele pelo Claude Code. A instalação do zero (relay, firmware, tokens) está no [README](README.md), em inglês.

---

## 1. O que ele faz

- **Olhos animados** no visor (0,96"), que acompanham o movimento. Ao virar, ele olha antes pro lado da curva; pra frente, arregala os olhos; de ré, aperta os olhos.
- **12 rostos:** neutral, happy, sad, angry, tired, surprised, curious, confused, thinking, love (corações), question (?) e sleepy.
- **9 truques:** dance, wiggle, party, spin, nod, shake, look_around, yawn e rest.
- **Mensagens curtas** na tela, até ~60 caracteres. Até 20 caracteres saem em letra grande.
- **Chamar sua atenção:** rosto de "?", uma sacudida e um texto curto, repetindo a cada 20 s por até 5 min.
- **Reage ao Claude sozinho:** olhos "pensando" enquanto o Claude trabalha, "?" quando ele precisa de você, feliz quando termina.
- **Modo ocioso:** de vez em quando faz uma gracinha sem sair do lugar. A cada poucos segundos faz uma careta (pisca, olha pros lados, ri, coração, bocejo). A tela nunca apaga.
- **Funciona em qualquer Wi-Fi comum** (guarda até 5 redes) e pode ser controlado de qualquer lugar pelo celular.

Ele **não tem sensores**: não vê obstáculos nem a beira da mesa. Por isso todo movimento dura no máximo 3 s.

---

## 2. Ligando

1. Ligue o robô (chave da bateria ou cabo USB-C).
2. A tela mostra `Wi-Fi...` enquanto ele procura uma rede salva.
3. Depois, uma de duas coisas acontece:
   - **Achou uma rede salva:** aparece o IP por alguns segundos, depois os olhos. Está pronto.
   - **Não achou nenhuma:** aparece `Setup: Desktop-Robot`. Veja a seção 3.

**Bolinha no canto superior direito da tela:** ele está no Wi-Fi mas sem conexão com a nuvem. Some sozinha quando conecta; ele tenta de novo a cada 5 s.

---

## 3. Wi-Fi

### Primeira vez, ou rede nova sem estar online

1. No celular, conecte na rede **`Desktop-Robot`** (sem senha).
2. A página abre sozinha. Se não abrir, acesse `http://192.168.4.1`.
3. Desça até **Wi-Fi networks**, digite o nome da rede e a senha e toque em **Save network**.
4. Toque em **Reboot robot**.

### Já online (por exemplo, cadastrar a rede do trabalho estando em casa)

1. Abra a página online (seção 4) e vá em **Wi-Fi networks**.
2. Adicione a rede. Pode cadastrar até 5.
3. Ao ligar o robô no outro lugar, ele entra sozinho na rede mais forte que conhece.

Regras:
- A senha precisa ter de 8 a 63 caracteres, ou ficar vazia para rede aberta.
- Senha salva nunca é mostrada de novo. Pra trocar, salve a mesma rede com a senha nova.
- Se você remover a rede em uso, ele continua conectado até reiniciar.
- **Não funciona** em rede com login de usuário da empresa (WPA2-Enterprise) nem em rede com página "aceitar termos". Nesses lugares, use o **hotspot do celular**.

---

## 4. Controle pelo celular (de qualquer lugar)

1. Abra **https://robot.example.com** no celular ou no PC.
2. Na primeira vez, cole o seu **token de usuário** e toque em **Save**. Ele fica salvo naquele navegador.
   - O token está no arquivo `relay/.dev.vars` da pasta do projeto, na linha `USER_TOKEN=`.
   - **Não compartilhe:** quem tem o token controla o robô.
3. No topo aparece o status: `online · <rede> · <sinal>` ou `robot offline`.

O que tem na página:

| Seção | Uso |
|---|---|
| **Drive** | Segure a seta pra andar; soltou, ele para. O ■ para na hora. Speed ajusta a velocidade. |
| **Tricks** | Os 9 truques. |
| **Mood level** | Quiet / Normal / Party (seção 7). |
| **Faces** | Os 12 rostos. Ficam até você escolher outro. |
| **Message** | Texto na tela (acentos são removidos: "ação" vira "acao"). **Back to eyes** volta aos olhos. |
| **Get attention** | Chama você, com texto opcional. **Clear attention** para. |
| **Claude events (test)** | Simula os eventos do Claude pra você ver as reações. |
| **Wi-Fi networks** | Lista, adiciona e remove redes; **Reboot robot**. |

---

## 5. Usando com o Claude (aqui no Claude Code)

### Conectar um Claude novo (qualquer PC, um comando)

1. No PC precisa ter **Claude Code** e **Node.js 18+** instalados.
2. Abra `https://robot.example.com` e vá no painel **Connect Claude Code**.
3. Clique em **Copy command**.
4. Cole num terminal desse PC (PowerShell, cmd ou bash) e dê Enter.
5. Deve aparecer `Done.`. Feche e abra o Claude Code de novo.

Pronto: o Claude passa a ter as ferramentas do robô, e o robô reage sozinho enquanto o Claude trabalha (pensando, "?" quando precisa de você, feliz quando termina).

- O comando já leva o seu token. **Não mande pra ninguém.**
- Token errado não muda nada no PC.
- Rodar duas vezes não duplica nada.
- Pra desligar um PC: no mesmo painel, abra **Disconnect a PC** e rode aquele comando.

### Conferir

O MCP **`robot`** já está instalado no seu Claude Code, para todos os projetos. Pra conferir:

```
claude mcp list
```

Deve aparecer `robot: https://robot.example.com/mcp (HTTP) - ✔ Connected`. Dentro do Claude Code, o comando `/mcp` também mostra.

### É só pedir em português

Exemplos:

- "Dá um oi pelo robô."
- "Mostra no robô: 'Reunião em 5 min'."
- "Faz o robô dançar."
- "Coloca cara de pensativo no robô enquanto você analisa esse código."
- "Quando terminar, me chama pelo robô."
- "Se precisar que eu decida algo, mostra um ? no robô."
- "Deixa o robô no modo quiet, estou numa call."
- "O robô está online? Em qual rede?"

### Ferramentas que o Claude usa

| Ferramenta | O que faz |
|---|---|
| `robot_status` | Diz se está online, a rede, o sinal, o nível e o rosto atual |
| `move` | Anda pra frente, trás, esquerda ou direita (0,1 a 3 s, velocidade 30–100%) |
| `stop` | Para as rodas |
| `set_face` | Troca o rosto, por um tempo ou até mudar |
| `look` | Aponta os olhos (cima, baixo, esquerda, direita...) |
| `show_message` | Mostra texto na tela |
| `get_attention` / `clear_attention` | Chama você e para de chamar |
| `do_trick` | Faz um truque |
| `set_level` | Muda o nível quiet / normal / party |

O Claude **não consegue mexer no Wi-Fi** do robô, de propósito, pra nunca deixá-lo desconectado.

### Dica: deixar o Claude "pensar" em usar o robô

Pra que o Claude use o robô por conta própria em todo projeto, acrescente no seu `~/.claude/CLAUDE.md`:

```markdown
## Robô
Tenho um robô de mesa conectado pelo MCP `robot`. Use-o com moderação para se expressar:
cara de "thinking" em tarefas longas, `get_attention` quando precisar de uma decisão minha,
um truque curto ao concluir algo grande. Respeite o nível atual (quiet = só rostos).
```

---

## 5b. Modo voz (conversar com o robô pelo celular)

O microfone e o alto-falante são os do **celular**; o robô responde com rosto, truques e movimentinhos.

1. Crie uma chave grátis em https://openrouter.ai/keys (conta grátis; os modelos `:free` não cobram).
2. No celular, abra `https://robot.example.com` (Chrome no Android, Safari no iPhone).
3. No painel **Voice**, cole a chave e toque em **Start voice**. Permita o microfone.
4. Fale. Ele pensa (olhos "pensando"), responde com voz de robozinho e reage no robô.
5. **Stop voice** para. **Forget key** apaga a chave do celular.

- A chave fica só nesse navegador e vai só pra OpenRouter, nunca pro relay.
- O nome dela é **Aurora**. Voz feminina automática; se não gostar, escolha outra na lista **Voice** (ela fala "Oi, eu sou a Aurora!" pra você ouvir).
- Personalidade: robozinha ingênua e fofa; às vezes a resposta inocente tem um duplo sentido que só adulto pega (nunca explícito).
- "Auto" escolhe o melhor modelo grátis e troca sozinho se um estiver ocupado. Se aparecer "Free models are busy", espere uns segundos e fale de novo.
- Fale com o celular perto; ele ouve de novo depois que termina de falar (e de se mexer).
- **Desligar:** peça "desliga" e ela fecha os olhos, apaga a tela e desliga de verdade (sono profundo, rodas travadas). Pra religar: switch, replugar o USB (com a bateria em OFF) ou o botão RST.
- **Memória longa:** ela lembra as últimas ~20 trocas palavra por palavra; as mais antigas viram anotações curtas sobre você (nomes, gostos, planos, piadas internas) que ela carrega pra sempre. Fica salvo só nesse celular, inclusive se fechar a página. **Forget conversation** apaga tudo.

Dá pra mandar ele fazer tudo no meio da conversa, inclusive várias coisas em sequência (até 6 por resposta):

| Você fala | Ele faz |
|---|---|
| "dança!", "faz uma festa", "gira", "balança", "acena que sim", "nega com a cabeça" | dance, party, spin, wiggle, nod, shake |
| "olha em volta", "boceja", "vai dormir" | look_around, yawn, rest (fecha os olhos até o próximo comando) |
| "anda pra frente 2 segundos", "dá ré", "vira pra esquerda" | anda/vira (0,3 a 3 s) |
| "olha pra cima / baixo / esquerda / direita / pra frente" | mexe os olhos |
| "para!" | para as rodas |
| "escreve OI na tela" | mostra o texto na tela por 8 s |
| "fica quietinho", "modo festa", "volta ao normal" | muda o nível (quiet / party / normal) |
| "dança e depois gira e olha pra cima" | faz tudo em ordem |

## 6. Reações automáticas (hooks)

Já estão instalados. Funcionam sozinhos, sem o Claude precisar lembrar do robô:

| No Claude Code | No robô |
|---|---|
| Você manda um prompt / uma ferramenta termina | Olhos "pensando" (olhando pros lados) |
| O Claude pede permissão ou faz uma pergunta | Cara de **?**, "Need you!" e uma sacudida (repete a cada 20 s) |
| O Claude termina a resposta | Feliz (quiet), aceno (normal) ou dancinha (party) |

- Com duas janelas do Claude abertas, "precisa de você" ganha de "trabalhando".
- Só o ID da sessão e o nome do evento saem do seu PC. Nunca seus prompts, arquivos ou saídas.
- Se a internet ou o robô cair, o Claude Code continua normal, sem travar.

**Desligar os hooks:**
```
node hooks/install.mjs --uninstall
```
**Ligar de novo:**
```
node hooks/install.mjs --url https://robot.example.com --token <USER_TOKEN>
```

**Usar em outro PC** (por exemplo, o do trabalho): veja a seção 5, "Conectar um Claude novo".

---

## 6b. Rotina do dia (funciona sem internet)

| Quando | O que ela faz |
|---|---|
| Todo dia 22h–06h | Dorme: olhos fechados, "Zzz" subindo, tela escura, rodas paradas |
| Seg–sex 06h–08h | Acordando: cara de sono, bocejos |
| Seg–sex 08h–17h | Pomodoro no relógio: foco de :00 a :25 e de :30 a :55 (linha fininha enchendo embaixo, quase sem caretas, sem andar); pausa de :25 a :30 e de :55 a :00 (espreguiçada bem pequena + "Pausa!"); na volta, aceninho + "Foco" |
| Seg–sex 11h30–13h | Almoço: "Almoco!", hamburguinho no canto, caras de fome |
| Seg–sex 17h–22h | Normal |
| Sáb–dom 06h–22h | Calma: tela mais escura, cochilos curtos, um movimentinho a cada 15–30 min |

- Qualquer comando (Claude, voz, página) ganha da rotina; ela volta 2 min depois do último. No nível **quiet** as rodas nunca mexem.
- A hora vem da internet. **Sem internet:** abra a página do hotspot (`192.168.4.1`) uma vez pelo celular, que ela pega a hora do celular. Enquanto não souber a hora, fica no modo normal.
- No topo da página aparece a hora e o modo (ex.: `14:32 focus`).
- Se as rodinhas só chiarem sem mexer, aumente `ROUTINE_SPEED` em `config.h`.

## 6b2. Extras: presença, pomodoro, agenda, olhos e jogos

- **Ela percebe quando você chega:** pelo Bluetooth, sem nada a configurar. Chegou alguém com celular perto: "Oi!" e um balancinho. Ninguém perto por 5 min: ela cochila. Sumiu por 3 h: cara triste, "Cade voce?". De noite ela ignora.
- **Pomodoro:** card **Pomodoro** na página, ou peça no modo voz ("começa um pomodoro"). 25 min de foco com barra na tela, 5 min de pausa em que ela pede pra você levantar, 4 rodadas.
- **Agenda:** no card **Calendar**, cole o link ICS privado (Outlook: Configurações > Calendário > Calendários compartilhados > Publicar > ICS). Ela chama sua atenção 2 min antes de cada reunião.
- **Olhos te seguem:** no card **Eyes follow me**, abra no PC com webcam e toque **Start**. Se ela olhar pro lado errado, marque "Swap left and right". O vídeo não sai do navegador.
- **Testes:** quando o Claude roda testes, ela fica curiosa; passou, ela acena; falhou, ela fica brava. O comando e a saída nunca saem do seu PC.
- **Jogos no modo voz:** "vamos jogar jokenpô" (a jogada dela é sorteada no celular, sem roubo), "batata quente" (passem ela de mão em mão até queimar) e "20 perguntas".
- **Ela imita o Claude:** lendo arquivo, os olhos varrem como quem lê; editando, olha pra baixo contente; rodando comando, olha pro lado; na web, olha pra cima.
- **Previsão às 8h e diário às 17h30:** de manhã ela mostra o tempo (e pede guarda-chuva se for chover); no fim da tarde, o resumo do dia (pomodoros, testes, tarefas, hora que você chegou).
- **Boca só no modo voz:** com a voz ligada ela ganha uma boquinha que mexe enquanto fala; desligou a voz, a boca some.
- **Ré:** a roda direita desta Aurora não gira pra trás; ao pedir ré ela dá meia-volta, anda e dá meia-volta de novo.
- **Brincadeiras mais longas:** dança 2×, balancinho 3× e giro 2× por toque.

## 6c. Quando alguém pega ela (precisa do sensor MPU-6050)

Com um módulo **MPU-6050 (GY-521)** ligado nos mesmos 4 fios da tela (VCC no 3.3V, GND, SDA no pino 8, SCL no 9):

- **Levantou:** "ME SOLTA!", cara brava e esperneia as rodinhas por 10 s; depois fica emburrada ("Hmpf!").
- **Pôs na mesa:** "Ufa..." e cara aliviada. **De cabeça pra baixo:** "SOCORRO!". **Sacudiu:** fica tonta.
- No modo voz ela reclama falando; o Claude vê `held` no status.
- Sem o sensor, nada muda.

## 7. Níveis (o "volume" do robô)

| Nível | Sozinho | Quando o Claude chama / termina |
|---|---|---|
| **quiet** | Não se mexe, só pisca | Só muda o rosto, sem movimento |
| **normal** (padrão) | Uma gracinha a cada 2–5 min | Pequena sacudida; aceno ao terminar |
| **party** | Gracinha a cada 45 s–2 min | Dança ao terminar |

Pra mudar: na página (**Mood level**) ou pedindo ao Claude ("deixa o robô em quiet"). O nível fica salvo mesmo desligando.

**No trabalho, em reunião:** use `quiet`.

Pra ajustar tempos e intensidades: `firmware/claude_robot/behavior.cpp`, no topo do arquivo. Depois regrave (seção 9).

---

## 8. Problemas comuns

| Sintoma | O que fazer |
|---|---|
| Página online mostra `robot offline` | Veja se a tela mostra a bolinha (sem nuvem) ou `Setup:` (sem Wi-Fi). No trabalho, a rede pode bloquear: use o hotspot do celular. |
| Claude diz "robot offline" | Mesma coisa: o robô não está conectado. |
| Tela `Setup: Desktop-Robot` | Nenhuma rede salva está ao alcance. Cadastre uma (seção 3). |
| Roda girando ao contrário | Em `firmware/claude_robot/config.h`, troque `LEFT_INVERT` ou `RIGHT_INVERT` para `true` e regrave. |
| Olhos olhando pro lado "errado" na curva | Em `config.h`, troque `LOOK_FROM_VIEWER` e regrave. |
| Motor dispara sozinho ao gravar | Normal durante a gravação: o chip solta os pinos. Para quando o firmware liga. |
| PC não acha o robô no USB | Use cabo **de dados** e veja se a tela está acesa. Segure BOOT, aperte RST, solte BOOT e tente de novo. |
| Token vazou | Gere novos tokens (README, passo 1), rode `npx wrangler deploy --secrets-file .dev.vars`, atualize `secrets.h` e regrave, depois reinstale MCP e hooks com o token novo. |

---

## 9. Manutenção (PowerShell, na pasta do projeto)

| Comando | Para quê |
|---|---|
| `.\scripts\flash.ps1` | Compila e grava o firmware pelo USB; acha a porta sozinho |
| `.\scripts\ota.ps1` | Compila e grava **pelo Wi-Fi** (mesma rede do robô); acha o IP sozinho |
| `.\scripts\backup-flash.ps1` | Salva uma cópia completa (4 MB) da memória do robô |
| `.\scripts\rollback.ps1` | Volta ao firmware original da Spotpear |
| `cd relay; npx wrangler deploy` | Publica mudanças da nuvem |
| `cd relay; npm test` | Roda os testes da nuvem |

Mudou a página (`ui/`)? O `flash.ps1` já regenera. Para a página online, rode `node scripts/gen-pages.mjs` e depois `npx wrangler deploy` dentro de `relay/`.
