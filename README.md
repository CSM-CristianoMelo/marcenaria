# Marcenaria

Controle simples dos projetos e do financeiro da marcenaria de móveis planejados. App web instalável (PWA) no mesmo formato do Caixa da Família e da Academia: funciona sem internet e sincroniza pelo Supabase.

O que faz:
- **Projetos**: cliente, telefone (botão de WhatsApp), o que é, valor fechado, data de entrega e situação (Orçamento, Aprovado, Produção, Montagem, Entregue, Perdido). Cada projeto mostra quanto já foi recebido, quanto falta, quanto foi gasto e o lucro previsto.
- **Lançar**: entrada ou saída em poucos toques, ligada a um projeto ou à oficina (custos gerais como aluguel e luz).
- **Extrato**: lançamentos do mês, com filtros e itens “a completar”.
- **Agenda**: calendário do mês com entregas de projetos e entradas/saídas de dinheiro por dia (verde/vermelho); toque no dia para ver os detalhes.
- **Caixa → Saldo**: saldo atual do caixa da empresa, atualizado à mão (uma ou mais contas), com histórico e lembrete quando passa do prazo (Ajustes).
- **Caixa → Gráficos**: evolução do saldo, entradas e saídas por mês, valor de projetos por mês e histórico de alterações do saldo.
- **Caixa → Mês**: entrou, saiu e saldo do mês; total a receber dos clientes; entregas atrasadas e próximas; gastos por categoria; lucro previsto dos projetos em andamento; exportação para Excel.
- **Ajustes**: categorias, formas de pagamento e quem tem acesso.

Arquivos:
- `index.html`, `app.js`: o app
- `sw.js`, `version.json`: guarda o app no aparelho e atualiza sozinho. A cada publicação aumente juntos `APP_VERSION` (app.js), `v` (version.json) e `VERSAO` (sw.js)
- `config.js`: endereço e chave pública do Supabase (mesmo projeto do Caixa da Família)
- `caixa.sql`: tabelas `marc_contas` e `marc_saldos` (saldo do caixa)
- `supabase.sql`: tabelas `marc_*` e regras do banco. Só e-mails da tabela `marc_equipe` veem os dados; o login é o mesmo do Caixa.
