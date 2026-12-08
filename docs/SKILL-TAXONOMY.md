# Skills taxonomy

Seeded by `database/migrations/0003_seed_skills.sql`. Every skill has a canonical name and lower-case **aliases**. Aliases are how resumes and job descriptions are read: "ASP.NET Core", "dotnet" and ".NET 8" all become **.NET Core**.

Rules
- Aliases only match whole words: `java` doesn't match "javascript", and `golang` is used for Go so the word "go" in a sentence isn't read as a skill.
- A skill name Sales types that isn't in the taxonomy is added automatically under **Other**, so posting never fails. Review "Other" from time to time and move good ones into a category with aliases (new migration).
- To add or change skills: write a migration with `insert … on conflict (slug) do update set aliases = excluded.aliases`.

## Frontend

| Skill | Aliases |
|---|---|
| Angular | angular, angular 2+, angularjs 2 |
| React | react, reactjs, react.js |
| Vue.js | vue, vuejs, vue.js |
| Next.js | next.js, nextjs |
| TypeScript | typescript, ts |
| JavaScript | javascript, js, es6 |
| RxJS | rxjs |
| NgRx | ngrx |
| Redux | redux, redux toolkit |
| HTML & CSS | html, css, html5, css3, scss, sass |
| Tailwind CSS | tailwind, tailwindcss |

## Backend: .NET

| Skill | Aliases |
|---|---|
| .NET Core | .net core, dotnet core, .net 6, .net 7, .net 8, .net, dotnet, asp.net core, aspnet core |
| C# | c#, csharp, c sharp |
| ASP.NET MVC | asp.net mvc, mvc |
| Entity Framework Core | entity framework, ef core, efcore |
| Web API | web api, rest api, restful |
| SignalR | signalr |
| Blazor | blazor |
| WCF | wcf |

## Backend: Java

| Skill | Aliases |
|---|---|
| Java | java, java 8, java 11, java 17, java 21, core java |
| Spring Boot | spring boot, springboot, spring framework |
| Hibernate | hibernate, jpa |
| Kotlin | kotlin |
| Maven | maven |
| Gradle | gradle |
| Microservices | microservices, micro services |

## JavaScript / MERN

| Skill | Aliases |
|---|---|
| Node.js | node, nodejs, node.js |
| Express.js | express, expressjs, express.js |
| MongoDB | mongodb, mongo |
| NestJS | nestjs, nest.js |
| GraphQL | graphql |

## Backend: Python & others

| Skill | Aliases |
|---|---|
| Python | python, python3 |
| Django | django |
| FastAPI | fastapi |
| Flask | flask |
| Go | golang, go lang |
| PHP | php, laravel |
| Ruby on Rails | ruby, rails, ruby on rails |

## Mobile

| Skill | Aliases |
|---|---|
| Flutter | flutter, dart |
| React Native | react native |
| iOS (Swift) | swift, ios, swiftui |
| Android | android, jetpack compose |
| .NET MAUI | maui, .net maui, xamarin |

## Data Engineering

| Skill | Aliases |
|---|---|
| SQL | sql, t-sql, tsql, pl/sql, plsql |
| Apache Spark | spark, pyspark, apache spark |
| Airflow | airflow, apache airflow |
| Kafka | kafka, apache kafka |
| dbt | dbt |
| Databricks | databricks |
| Snowflake | snowflake |
| Azure Data Factory | azure data factory, adf |
| ETL / ELT | etl, elt, data pipelines |
| Power BI | power bi, powerbi |
| Tableau | tableau |

## Data Science & AI

| Skill | Aliases |
|---|---|
| Machine Learning | machine learning, ml, scikit-learn, sklearn |
| Deep Learning | deep learning, pytorch, tensorflow |
| LLMs & GenAI | llm, genai, generative ai, openai, prompt engineering, rag |
| LLM Agents | llm agents, agentic ai, ai agents, langchain, langgraph, semantic kernel |
| NLP | nlp, natural language processing |
| Computer Vision | computer vision, opencv |

## Databases

| Skill | Aliases |
|---|---|
| SQL Server | sql server, mssql, ms sql, microsoft sql server |
| PostgreSQL | postgresql, postgres, supabase |
| MySQL | mysql, mariadb |
| Oracle DB | oracle, oracle db |
| Redis | redis |
| Cosmos DB | cosmos db, cosmosdb |
| Elasticsearch | elasticsearch, elastic, opensearch |

## Cloud

| Skill | Aliases |
|---|---|
| Azure | azure, microsoft azure |
| AWS | aws, amazon web services |
| Google Cloud | gcp, google cloud |
| Azure Functions | azure functions |
| Serverless | serverless, lambda, aws lambda |

## DevOps & Platform

| Skill | Aliases |
|---|---|
| Docker | docker, containers |
| Kubernetes | kubernetes, k8s, aks, eks, gke |
| Terraform | terraform, iac |
| Azure DevOps | azure devops, ado, vsts |
| GitHub Actions | github actions |
| Jenkins | jenkins |
| GitLab CI | gitlab ci, gitlab |
| Ansible | ansible |
| Linux | linux, bash, shell scripting |
| Observability | prometheus, grafana, datadog, app insights, application insights, observability |

## Testing & QA

| Skill | Aliases |
|---|---|
| Selenium | selenium |
| Playwright | playwright |
| Cypress | cypress |
| Jest | jest |
| xUnit / NUnit | xunit, nunit, mstest |
| JUnit | junit |
| API Testing | postman, rest assured, api testing |
| Performance Testing | jmeter, k6, performance testing |

## Practices & Other

| Skill | Aliases |
|---|---|
| Agile / Scrum | agile, scrum, kanban |
| System Design | system design, solution architecture, software architecture |
| Application Security | owasp, appsec, application security |
| UI/UX Design | figma, ui/ux, ux design, ui design |
