// Demo master resumes for the resume builder. Same content as the resume inserts in database/seed/demo_seed.sql.
import { ResumeData } from '../models';
export type { ResumeData };

export const DEMO_RESUMES: Record<string, ResumeData> = {
  // Real data: from a real resume, in the standard format (profile summary, technical skills, certifications, major projects).
  "shivanshu@demo.55": {
    "headline": "Full-stack .NET Engineer | 5+ Years of Experience",
    "summary": "Software Engineer with 5+ years of progressive experience in the US healthcare technology domain, specialising in end-to-end enterprise application development across the full SDLC. Proven track record in building scalable, high-availability .NET Core and React-based platforms, solving complex production challenges across Claims Processing, Care Management, and Data Reporting lines of business. Expert in integrating Power BI dashboards with ETL-backed analytics for real-time healthcare data visualisation and decision support. Hands-on experience with Generative AI, leveraging prompt engineering and API-based solutions to automate workflows and enhance user experience. Recognised twice as a Star Performer for delivering critical resolutions under tight deadlines. Adept in Agile/Scrum methodologies, SOLID design principles, CI/CD automation, and cross-functional collaboration.",
    "phone": "",
    "links": [],
    "skills": [
      "Java",
      "Python",
      "C#",
      "TypeScript",
      "React",
      "Angular",
      "HTML5",
      "CSS3",
      "Bootstrap",
      ".NET Core Web API",
      "MVC",
      "LINQ",
      "Entity Framework",
      "SQL Server",
      "MySQL",
      "Redis",
      "Power BI",
      "DAX",
      "SSIS",
      "SQLAlchemy",
      "ETL Design & Optimization",
      "Selenium",
      "Karate",
      "TestNG",
      "Cucumber (BDD)",
      "Jest",
      "SonarQube",
      "Git",
      "Jenkins",
      "Azure DevOps",
      "Docker",
      "CI/CD Pipelines",
      "Generative AI",
      "Prompt Engineering",
      "LSTM",
      "Naive Bayes",
      "NLP",
      "OCR",
      "Agile",
      "Scrum",
      "SOLID Principles",
      "Low Level Design",
      "OOPS",
      "DBMS",
      "RabbitMQ"
    ],
    "experience": [
      {
        "company": "Optum (UHG)",
        "title": "Full-Stack Engineer",
        "location": "",
        "start": "2024-10",
        "end": "2026-06",
        "project": "Full-Stack Application Development & Security Modernization",
        "description": "Senior-level ownership of backend and frontend development across enterprise healthcare applications, focusing on performance optimization, security hardening, CI/CD maturity, and responsive UI delivery. The engagement also includes leading integration of a new enterprise security dashboard, resolving critical code quality issues, and containerizing services for cloud-native deployment.",
        "tech": [
          ".NET Core Web API",
          "MVC",
          "React",
          "Jest",
          "SSIS",
          "Azure DevOps",
          "Docker",
          "C#",
          "SQL Server",
          "RBAC",
          "SonarQube",
          "Git"
        ],
        "bullets": [
          "Designed and developed backend services using .NET Core Web API and MVC with role-based access control (RBAC), achieving 5% improvement in application load times through code optimization and caching strategies",
          "Built responsive, accessible React interfaces with reusable component libraries, integrating Jest unit tests to enforce code quality standards and improving user experience metrics by 10%",
          "Created and optimized SSIS packages for efficient ETL pipelines, ensuring reliable and timely data movement for reporting and analytics consumption",
          "Managed end-to-end CI/CD pipelines using Azure DevOps, containerized microservices with Docker, and maintained smooth deployment cycles with rollback capabilities",
          "Spearheaded enterprise security improvements by applying platform patches and leading cross-functional collaboration to integrate a new security dashboard, resolving 1,600+ SonarQube violations and achieving sustained quality gate passage",
          "Mentored junior developers on SOLID principles, code review standards, and Agile delivery practices, raising overall team code quality and reducing post-deployment defect rates"
        ]
      },
      {
        "company": "Optum (UHG)",
        "title": "Software Engineer",
        "location": "",
        "start": "2023-03",
        "end": "2024-09",
        "project": "Claims & Care Management Platform (LOB Production Support & Feature Development)",
        "description": "Enterprise-grade US healthcare application supporting two lines of business (LOBs), Claims Processing and Care Management. The platform handled end-to-end workflows including dynamic form submissions, campaign enrollment, rebuttal logic, role-based access, and accessibility compliance for healthcare operations staff.",
        "tech": [
          ".NET Core",
          "Entity Framework",
          "Angular",
          "HTML5",
          "Bootstrap",
          "SQL Server",
          "MySQL",
          "Power BI",
          "DAX",
          "Java",
          "Cucumber",
          "BDD",
          "Git"
        ],
        "bullets": [
          "Owned and resolved all P2-to-P1 production incidents across two healthcare LOBs using .NET Core, Entity Framework, and SQL Server/MySQL, ensuring SLA compliance and zero regression",
          "Architected and delivered 20+ dynamic Angular forms with configurable free-flow rebuttal logic, reducing manual case-handling effort by significant margins",
          "Designed and implemented a single-instance application with modular architecture to accommodate rapidly evolving business requirements, ensuring maintainability and backward compatibility",
          "Integrated Power BI dashboards with secure, role-based access by building backend ETL pipelines and DAX-driven reporting logic for real-time data delivery to healthcare executives",
          "Engineered and deployed three accessibility themes (Protan, Deutran, Tritan) to enhance platform usability for color-vision-impaired healthcare workers, ensuring ADA compliance",
          "Automated CMT application processes including campaign enrollment validation and scripting using Java and Cucumber (BDD), significantly reducing manual QA cycles and streamlining operations",
          "Led cross-team collaboration to integrate a new security dashboard, resolving 1,600+ SonarQube issues and ensuring the application consistently passed the quality gate"
        ]
      }
    ],
    "projects": [],
    "education": [],
    "certifications": [
      "FSE Certified (2023–Present) – Full Stack Engineering with .NET Core, C#, SQL Server, React, Angular, REST APIs (Optum/UHG)",
      "FSE Data Exam Cleared – Full Stack Data Engineering validated in ETL, Python, Azure, and SQL",
      "Youngest TDP at Optum to clear both FSE Data & FSE Dot Net certifications",
      "Star Performer Award – November 2022 & July 2023 (Optum UHG) for high-quality delivery under critical deadlines",
      "Top 10 Runner-Up – Optum Elevate Hackathon 2023 (UI/UX, APIs, and cross-team collaboration)",
      "Global Rank 2630 – LeetCode Biweekly Contest (Data Structures & Algorithms proficiency)",
      "CodeVita – Cleared Round 1; Top 500 in Round 2 (competitive coding and real-time logic)",
      "CodeChef July Challenge DIV 2 – Rank 562 (algorithm optimization and clean coding)"
    ]
  },
  "john.carter@demo.55": {
    "headline": ".NET Lead",
    "summary": ".NET lead with 8 years building line-of-business systems on C#, ASP.NET Core and SQL Server, and Angular front ends. Currently leading the API layer of a retail POS modernisation on Azure. Comfortable owning design, code review and delivery for a team of four to six engineers.",
    "phone": "+44 7700 900412",
    "links": [
      "linkedin.com/in/john-carter-dev"
    ],
    "skills": [
      "C#",
      "ASP.NET Core",
      "Web API",
      "Entity Framework Core",
      "SQL Server",
      "Angular",
      "TypeScript",
      "Azure",
      "Azure DevOps",
      "xUnit"
    ],
    "experience": [
      {
        "company": "FiftyFive Technologies",
        "title": "Tech Lead, .NET",
        "location": "London",
        "start": "2022-04",
        "end": null,
        "bullets": [
          "Lead a squad of five rebuilding a retail POS platform as REST APIs on .NET 8 and EF Core, serving 1,200 stores.",
          "Split a 400k-line monolith into six services behind Azure API Management with zero-downtime cut-over.",
          "Brought average SQL Server query time on the pricing service from 900 ms to 120 ms with indexing and query rewrites.",
          "Set up Azure DevOps pipelines with xUnit and integration tests; release frequency went from monthly to weekly.",
          "Run code reviews and mentor two junior developers; both promoted within 18 months."
        ]
      },
      {
        "company": "Northwind Retail Systems",
        "title": "Senior Software Engineer",
        "location": "Reading",
        "start": "2018-06",
        "end": "2022-03",
        "bullets": [
          "Built the Angular back-office used by store managers for stock, rotas and returns.",
          "Designed the order-sync API between stores and head office in ASP.NET Core, handling 2M calls a day.",
          "Introduced unit testing standards and raised coverage on core modules from 20% to 75%."
        ]
      },
      {
        "company": "Brightline Software",
        "title": "Software Engineer",
        "location": "Reading",
        "start": "2016-07",
        "end": "2018-05",
        "bullets": [
          "Developed C# Windows services and SQL Server stored procedures for an insurance broker's policy system.",
          "Maintained a WebForms customer portal and migrated key pages to ASP.NET MVC."
        ]
      }
    ],
    "projects": [
      {
        "name": "Store pricing engine",
        "tech": [
          ".NET 8",
          "Azure Service Bus",
          "Redis"
        ],
        "bullets": [
          "Event-driven price updates pushed to tills in under 5 seconds."
        ]
      }
    ],
    "education": [
      {
        "school": "University of Reading",
        "degree": "BSc Computer Science",
        "year": "2016"
      }
    ],
    "certifications": [
      "Microsoft Certified: Azure Developer Associate (AZ-204)"
    ]
  },
  "james.wilson@demo.55": {
    "headline": "Full-Stack Developer",
    "summary": "Full-stack developer with 4 years of Angular and ASP.NET Core experience on internal business applications. Enjoys turning messy manual processes into clean, well-tested web workflows.",
    "phone": "+44 7700 900518",
    "links": [
      "github.com/jwilson-dev"
    ],
    "skills": [
      "Angular",
      "TypeScript",
      "ASP.NET Core",
      "C#",
      "SQL Server",
      "RxJS",
      "Git"
    ],
    "experience": [
      {
        "company": "FiftyFive Technologies",
        "title": "Software Developer",
        "location": "Manchester",
        "start": "2022-09",
        "end": null,
        "bullets": [
          "Building the new HR portal in Angular 17 and ASP.NET Core: leave, onboarding and expense flows for 3,000 staff.",
          "Replaced paper onboarding with a guided form that cut new-joiner setup from three days to one.",
          "Wrote reusable Angular form components and REST endpoints with validation shared across five modules."
        ]
      },
      {
        "company": "Pennine Logistics",
        "title": "Junior Developer",
        "location": "Leeds",
        "start": "2021-01",
        "end": "2022-08",
        "bullets": [
          "Maintained a .NET Framework warehouse app and added barcode-scanning screens.",
          "Wrote SQL Server reports for the operations team."
        ]
      }
    ],
    "projects": [],
    "education": [
      {
        "school": "University of Manchester",
        "degree": "BSc Software Engineering",
        "year": "2020"
      }
    ],
    "certifications": []
  },
  "olivia.brown@demo.55": {
    "headline": "Angular Developer",
    "summary": "Angular developer with 5 years building data-heavy single-page apps. Strong on RxJS, NgRx state management and accessible, responsive UI.",
    "phone": "+44 7700 900233",
    "links": [
      "linkedin.com/in/olivia-brown-ui"
    ],
    "skills": [
      "Angular",
      "TypeScript",
      "RxJS",
      "NgRx",
      "HTML/CSS",
      "Jest",
      "SQL Server"
    ],
    "experience": [
      {
        "company": "FiftyFive Technologies",
        "title": "Senior Front-End Developer",
        "location": "Bristol",
        "start": "2021-05",
        "end": null,
        "bullets": [
          "Built an insurance claims workbench in Angular and NgRx used by 400 handlers daily.",
          "Cut first load from 6 s to 1.8 s with lazy-loaded routes and OnPush change detection.",
          "Led an accessibility pass to WCAG 2.1 AA, fixing 120 issues found by axe and screen-reader testing."
        ]
      },
      {
        "company": "Avon Digital",
        "title": "Front-End Developer",
        "location": "Bristol",
        "start": "2019-03",
        "end": "2021-04",
        "bullets": [
          "Delivered Angular dashboards for three clients in retail and travel.",
          "Introduced Jest unit tests and a shared component library."
        ]
      }
    ],
    "projects": [],
    "education": [
      {
        "school": "University of Bath",
        "degree": "BSc Computer Science",
        "year": "2019"
      }
    ],
    "certifications": []
  },
  "sophie.taylor@demo.55": {
    "headline": "Front-End Engineer",
    "summary": "Front-end engineer with 6 years in React and TypeScript, most recently leading the UI of a marketing analytics product. Cares about fast charts, clean state management and good tests.",
    "phone": "+44 7700 900671",
    "links": [
      "github.com/sophietaylor"
    ],
    "skills": [
      "React",
      "TypeScript",
      "Redux",
      "Next.js",
      "Node.js",
      "AWS",
      "Jest"
    ],
    "experience": [
      {
        "company": "FiftyFive Technologies",
        "title": "Front-End Lead",
        "location": "Edinburgh",
        "start": "2021-02",
        "end": null,
        "bullets": [
          "Lead front end for a martech dashboard in React, TypeScript and Redux Toolkit used by 2,000 campaign managers.",
          "Rebuilt charting with virtualised series; dashboards with 50k points now render in under 300 ms.",
          "Own the Node.js backend-for-frontend that aggregates REST and GraphQL sources.",
          "Set up Jest and React Testing Library; 80% coverage on shared components."
        ]
      },
      {
        "company": "Thistle Media",
        "title": "JavaScript Developer",
        "location": "Edinburgh",
        "start": "2018-08",
        "end": "2021-01",
        "bullets": [
          "Built Next.js marketing sites and a React content editor.",
          "Moved hosting to AWS (S3, CloudFront, Lambda), halving hosting cost."
        ]
      }
    ],
    "projects": [],
    "education": [
      {
        "school": "University of Edinburgh",
        "degree": "MA Informatics",
        "year": "2018"
      }
    ],
    "certifications": [
      "AWS Certified Cloud Practitioner"
    ]
  },
  "chloe.adams@demo.55": {
    "headline": "MERN Developer",
    "summary": "MERN developer with 3 years building REST APIs in Node.js and Express with MongoDB, and React front ends. Currently learning TypeScript and NestJS.",
    "phone": "+44 7700 900184",
    "links": [
      "github.com/chloeadams"
    ],
    "skills": [
      "React",
      "Node.js",
      "Express",
      "MongoDB",
      "JavaScript"
    ],
    "experience": [
      {
        "company": "FiftyFive Technologies",
        "title": "Software Developer",
        "location": "Manchester",
        "start": "2023-01",
        "end": null,
        "bullets": [
          "Built booking and payments APIs in Node.js and Express with MongoDB for a healthtech client.",
          "Created React screens for appointment scheduling used across 40 clinics.",
          "Added request validation and logging that cut production errors by a third."
        ]
      },
      {
        "company": "Code Nation bootcamp",
        "title": "Trainee Developer",
        "location": "Manchester",
        "start": "2022-06",
        "end": "2022-12",
        "bullets": [
          "Built a full-stack MERN project as part of a 16-week programme."
        ]
      }
    ],
    "projects": [
      {
        "name": "Gym class tracker",
        "tech": [
          "React",
          "Express",
          "MongoDB"
        ],
        "bullets": [
          "Side project with 300 weekly users; deployed on Render."
        ]
      }
    ],
    "education": [
      {
        "school": "University of Salford",
        "degree": "BSc Mathematics",
        "year": "2021"
      }
    ],
    "certifications": []
  },
  "daniel.harris@demo.55": {
    "headline": "Data Engineer",
    "summary": "Data engineer with 7 years building batch and streaming pipelines in Python, Spark and SQL. Currently migrating a warehouse to Databricks and starting to feed data to LLM-based tools.",
    "phone": "+44 7700 900359",
    "links": [
      "linkedin.com/in/daniel-harris-data"
    ],
    "skills": [
      "Python",
      "Apache Spark",
      "SQL",
      "Airflow",
      "Databricks",
      "ETL"
    ],
    "experience": [
      {
        "company": "FiftyFive Technologies",
        "title": "Senior Data Engineer",
        "location": "Leeds",
        "start": "2020-10",
        "end": null,
        "bullets": [
          "Leading a warehouse migration from on-prem SQL Server to Databricks Delta Lake: 180 tables, 4 TB.",
          "Built Spark streaming jobs that process 30M shipment events a day with under 2 minutes of lag.",
          "Orchestrate 60+ Airflow DAGs with alerting and data-quality checks.",
          "Prototyped a feature store feeding an LLM agent that answers shipment-status questions."
        ]
      },
      {
        "company": "Ridings Bank",
        "title": "Data Engineer",
        "location": "Leeds",
        "start": "2017-09",
        "end": "2020-09",
        "bullets": [
          "Wrote Python ETL jobs and SQL models for regulatory reporting.",
          "Cut the nightly batch from 7 hours to 2 by moving joins into Spark."
        ]
      }
    ],
    "projects": [],
    "education": [
      {
        "school": "University of Leeds",
        "degree": "MSc Data Science",
        "year": "2017"
      }
    ],
    "certifications": [
      "Databricks Certified Data Engineer Associate"
    ]
  }
};
