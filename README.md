# MajConv API Server

MajConv API Server provides RESTful endpoints for Maimai Converted Charts. Supposed to be used with MajConvFront(https://github.com/Admirable0531/MajConvFront)

## Features

- Syncing with google drive (Havent Done)
- Creates a database to track.mp3, maidata.txt and bg.png/.jpg
- Easy access to the resources by endpoints

## IMPORTANT

- All charts are pulled from the maisquared drive from the AstroDX discord AND DOES NOT BELONG TO ME. (https://discord.gg/6fpETgpvjZ)

### Prerequisites

- Node.js (v20+)
- npm

### Installation

```bash
git clone https://github.com/Admirable0531/MajConvAPI.git
cd api-server
npm install
```

HAVENT WRITTEN TUTORIAL YET

### Running the Server

```bash
npm start
```

The server will start on `http://localhost:5000`.


## Environment Variables

- Create a `.env` file in the root directory using the `.env.example` as a template

- Get a credentials.json from Google Workspace and place it in the root folder
