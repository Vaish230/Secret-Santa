# Secret Santa, Sorted

Requires Node 22+.

    npm install
    cp backend/.env.example backend/.env
    cp frontend/.env.example frontend/.env
    npm run dev:api    # http://localhost:3001/health
    npm run dev:web    # http://localhost:5173
    npm run check      # types, lint, tests, build, CDK synth

Deploying needs an AWS account: `aws configure`, then in `infrastructure/`,
`npx cdk bootstrap` and `npm run deploy -- -c stage=dev -c origin=<frontend URL>`.
This creates billable resources.
