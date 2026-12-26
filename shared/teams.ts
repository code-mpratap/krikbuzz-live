import type { Team } from './types.ts';

// Fictional teams and players: no real person's record is ever made up by the simulator.
export const METEORS: Team = {
  name: 'Mumbai Meteors', short: 'MUM',
  players: ['Arnav Kelkar', 'Dev Sawant', 'Rohan Pradhan', 'Kabir Naik', 'Ishaan Mhatre', 'Yash Gokhale', 'Tejas Bhosle', 'Nikhil Rane', 'Farhan Qazi', 'Omkar Jadhav', 'Samar Dalvi'],
};
export const COMETS: Team = {
  name: 'Chennai Comets', short: 'CHE',
  players: ['Karthik Selvan', 'Aravind Mohan', 'Vignesh Raja', 'Surya Narayan', 'Pranav Iyer', 'Dinesh Balan', 'Ashwath Kumaran', 'Manoj Pandian', 'Harish Velu', 'Gokul Anand', 'Naveen Durai'],
};
export const RHINOS: Team = {
  name: 'Delhi Rhinos', short: 'DEL',
  players: ['Aditya Khurana', 'Lakshay Sethi', 'Harman Gill', 'Mayank Tomar', 'Zaid Ansari', 'Parth Chawla', 'Vivaan Bhatia', 'Gurnoor Bedi', 'Shaurya Rathi', 'Imran Saifi', 'Kunal Dagar'],
};
export const TIDES: Team = {
  name: 'Kolkata Tides', short: 'KOL',
  players: ['Sourav Mondal', 'Anirban Pal', 'Rishav Dutta', 'Debjit Ghosh', 'Arko Sen', 'Subho Basu', 'Tanmoy Kar', 'Abir Laha', 'Rahul Majhi', 'Joy Biswas', 'Pritam Saha'],
};
export const CHARGERS: Team = {
  name: 'Bengaluru Chargers', short: 'BLR',
  players: ['Nihal Gowda', 'Prajwal Shetty', 'Rakesh Hegde', 'Chirag Bhat', 'Tarun Reddappa', 'Manish Kamath', 'Suhas Rao', 'Vinay Murthy', 'Deepak Naidu', 'Anoop Pai', 'Girish Kulal'],
};
export const FALCONS: Team = {
  name: 'Hyderabad Falcons', short: 'HYD',
  players: ['Sai Teja', 'Rehan Baig', 'Charan Goud', 'Azhar Moin', 'Nitin Varma', 'Bhargav Yadla', 'Salman Shareef', 'Lokesh Challa', 'Faisal Hyder', 'Ravi Kondapur', 'Srikar Boda'],
};
export const FORTS: Team = {
  name: 'Jaipur Forts', short: 'JAI',
  players: ['Yuvraj Shekhawat', 'Hemant Rathore', 'Kartik Meena', 'Devansh Bhati', 'Lalit Soni', 'Mohit Jangid', 'Gaurav Khinchi', 'Arjun Solanki', 'Sohail Pathan', 'Bharat Gurjar', 'Naresh Saini'],
};
export const NAWABS: Team = {
  name: 'Lucknow Nawabs', short: 'LUC',
  players: ['Ayaan Rizvi', 'Shivam Tiwari', 'Raghav Mishra', 'Danish Kazmi', 'Utkarsh Dubey', 'Prateek Awasthi', 'Zeeshan Abbas', 'Anurag Pandey', 'Kamran Naqvi', 'Saurabh Yadav', 'Himanshu Pal'],
};

/** Two extra batters and two extra bowlers per side, so an admin has a playing XI to choose. */
const RESERVES: Record<string, [string, string, string, string]> = {
  MUM: ['Advait Kulkarni', 'Neel Chitre', 'Pranit More', 'Sahil Thakur'],
  CHE: ['Ganesh Murugan', 'Ajay Sundar', 'Kavin Prakash', 'Elango Raman'],
  DEL: ['Tushar Malik', 'Ansh Kapoor', 'Ritik Dahiya', 'Sameer Khan'],
  KOL: ['Sayan Roy', 'Ishan Bose', 'Kaushik Dey', 'Nabin Sarkar'],
  BLR: ['Darshan Urs', 'Akash Nayak', 'Kiran Poojary', 'Mohan Gatti'],
  HYD: ['Abhinav Rao', 'Imad Khan', 'Praveen Nalla', 'Yusuf Ali'],
  JAI: ['Karan Chauhan', 'Vikram Sisodia', 'Ramesh Dhakad', 'Irfan Qureshi'],
  LUC: ['Alok Shukla', 'Hamza Siddiqui', 'Vipin Rawat', 'Nadeem Ansari'],
};
export interface Squad extends Team { squad: string[] }
/** Each squad is listed in batting order. `players` is the usual XI. */
export const SQUADS: Squad[] = [METEORS, COMETS, RHINOS, TIDES, CHARGERS, FALCONS, FORTS, NAWABS].map((t) => {
  const [a, b, c, d] = RESERVES[t.short];
  return { ...t, squad: [...t.players.slice(0, 5), a, b, ...t.players.slice(5), c, d] };
});
