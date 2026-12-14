# Simulador de Fluxo de Caixa

Projeto de portfólio que simula a gestão de caixa de um pequeno negócio. A tela de acesso usa dados fictícios já preenchidos.

## Recursos

- Registro de entradas, saídas, contas a pagar e contas a receber.
- Comparação entre saldo atual e saldo projetado para 7 ou 30 dias, com alerta de saldo negativo.
- Próximos vencimentos, movimentação semanal e extrato com filtros, edição e exclusão de lançamentos.
- Anexo opcional de comprovantes em PDF, JPG, PNG ou WebP, com acesso pelo extrato.
- Lançamentos e comprovantes salvos no navegador e opção de restaurar os exemplos.

## Executar localmente

Abra o terminal na pasta do projeto e execute `python -m http.server 8000`. Se o comando do Python no seu computador for `python3`, use `python3 -m http.server 8000`.

Abra [http://localhost:8000](http://localhost:8000) e clique em **Entrar na demonstração**.

O projeto usa HTML, CSS e JavaScript e pode ser servido como um site estático.
