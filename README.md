# Ryan Taylor Rose

Source code for my portfolio website.

## Running locally

### Prerequisites

- [Node.js](https://nodejs.org/) (a version supported by Next.js 16, i.e. 20.9 or later)
- npm

### Setup

1. Install dependencies:

   ```bash
   npm install
   ```

2. Create a `.env.local` file in the project root with the following variables (this file is git-ignored):

   ```bash
   # AWS credentials with access to the `rytrose-personal-website` S3 bucket.
   # Required for the graffiti canvas (/graffiti) to load and save state.
   RYTROSE_AWS_ACCESS_KEY_ID=...
   RYTROSE_AWS_SECRET_ACCESS_KEY=...

   # Admin key used to authorize clearing the graffiti canvas.
   RYTROSE_ADMIN_KEY=...

   # Optional: set to "true" to shorten the graffiti paint refill time for development.
   NEXT_PUBLIC_DEV=true
   ```

   The rest of the site works without AWS credentials; only the graffiti API (`/api/graffiti`) needs them.

3. Start the development server:

   ```bash
   npm run dev
   ```

   The site will be available at [http://localhost:3000](http://localhost:3000).

### Other commands

```bash
npm run build  # Create a production build
npm run start  # Serve the production build (run `npm run build` first)
npm run lint   # Run ESLint
```
