// What a competition record is written with. Firebase itself is mocked.
jest.mock("../firebase", () => ({ db: {} }));
jest.mock("firebase/firestore", () => ({
  addDoc: jest.fn(), collection: jest.fn(() => "competitions"), deleteDoc: jest.fn(),
  doc: jest.fn(), getDocs: jest.fn(), orderBy: jest.fn(),
  query: jest.fn(), serverTimestamp: jest.fn(() => "now"), updateDoc: jest.fn(), where: jest.fn(),
}));

const { addDoc, doc, updateDoc } = require("firebase/firestore");
const C = require("./competitions");

const base = { name: "Cup", farm: "", country: "IL", startDate: "2026-12-04", endDate: "" };

// react-scripts resets mocks before every test, so the path builder is set here.
beforeEach(() => { doc.mockImplementation((_db, ...path) => path.join("/")); });

test("a competition is created with both switches off", async () => {
  await C.createCompetition(base);
  expect(addDoc.mock.calls[0][1]).toMatchObject({ grandPrix: false, secondShooter: false });
});

test("the switches are stored as true or false, whatever the form hands over", async () => {
  await C.createCompetition({ ...base, grandPrix: true, secondShooter: "yes" });
  expect(addDoc.mock.calls[0][1]).toMatchObject({ grandPrix: true, secondShooter: false });
});

test("changing one switch writes that switch only", async () => {
  await C.updateCompetition("c1", { grandPrix: true });
  expect(updateDoc).toHaveBeenCalledWith("competitions/c1", { grandPrix: true });
});

test("an update cannot change anything but the two switches", async () => {
  await C.updateCompetition("c1", { secondShooter: false, name: "Other", startDate: "2030-01-01" });
  expect(updateDoc).toHaveBeenCalledWith("competitions/c1", { secondShooter: false });
});
