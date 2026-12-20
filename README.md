# SMIU 3D Campus Navigator

**Project owner — [Darshan Lohana](https://github.com/Darshan-Lohana)**

[Open the campus](https://darshan-lohana.github.io/smiu-smartnav-3d/) · [Download the VS Code project](https://github.com/Darshan-Lohana/smiu-smartnav-3d/archive/refs/heads/main.zip)

How do you get from the Main Gate to the AI lab on the second floor? Pick a destination and follow the student through the campus. Try the same trip with the lift out of service to see how the route changes.

This is a student project about pathfinding. The buildings and distances are approximate.

## Run it in VS Code

1. Extract the ZIP. In VS Code, open the folder that contains `package.json`.
2. Press **F5**. Choose **Campus in Edge** or **Campus in Chrome** if prompted.
3. Pick **Main Gate** and **IT-201**, then start the search.

The ready-to-run app is **[dist/index.html](dist/index.html)**. You can also double-click that file in Windows. It works offline without Node.js or a local server.

Leave **Lite** on for older laptops. If your browser can't start 3D, the app opens the 2D map.

## Explore the campus

- Choose a room from **Interior tour**. Use the arrows to move between stops and the camera button to save a postcard.
- Walk with **WASD** and drag to look around. Press **1** to follow the student, **2** for an overhead view or **3** for first person.
- Press **T** to change the light. Press **Esc** to return to the controls.
- Open **Benchmark** to compare BFS, DFS, uniform-cost search, greedy best-first search and A* on the same route. Compare the cost of each route and how many places each search checked.

## Edit the project

For live edits, install Node.js 22.12+ or 24 LTS. Run these commands in the VS Code terminal on Windows.

```powershell
npm.cmd ci
npm.cmd run dev
```

Open the address printed in the terminal. Keep the terminal running while you work. On macOS or Linux use `npm` instead of `npm.cmd`.

The campus layout is in `js/campusData.js`, route planning is in `js/searchAlgorithms.js` and the room tour is in `js/campusDetails.js`. With the development server running, open `/tests/algorithms.test.html` or `/tests/walkthrough.test.html` to check your changes.

Run `npm.cmd run build` to refresh the offline file that F5 opens.
