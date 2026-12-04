# Marcenaria

Controle simples dos projetos e do financeiro da marcenaria de móveis planejados. App web instalável (PWA) no mesmo formato do Caixa da Família e da Academia: funciona sem internet e sincroniza pelo Supabase.

O que faz:
- **Projetos**: cliente, telefone (botão de WhatsApp), o que é, valor fechado, data de entrega e situação (Orçamento, Aprovado, Produção, Montagem, Entregue, Perdido). Cada projeto mostra quanto já foi recebido, quanto falta, quanto foi gasto e o lucro previsto.
- **Lançar**: entrada ou saída em poucos toques, ligada a um projeto ou à oficina (custos gerais como aluguel e luz).
- **Extrato**: lançamentos do mês, com filtros e itens “a completar”.
- **Agenda**: calendário do mês com entregas de projetos e entradas/saídas de dinheiro por dia (verde/vermelho); toque no dia para ver os detalhes.
- **Resumo**: entrou, saiu e saldo do mês; total a receber dos clientes; entregas atrasadas e próximas; gastos por categoria; lucro previsto dos projetos em andamento; exportação para Excel.
- **Ajustes**: categorias, formas de pagamento e quem tem acesso.

Arquivos:
- `index.html`, `app.js`: o app
- `sw.js`: guarda o app no aparelho para abrir offline (aumente `VERSAO` a cada publicação)
- `config.js`: endereço e chave pública do Supabase (mesmo projeto do Caixa da Família)
- `supabase.sql`: tabelas `marc_*` e regras do banco. Só e-mails da tabela `marc_equipe` veem os dados; o login é o mesmo do Caixa.
