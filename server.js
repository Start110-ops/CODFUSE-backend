const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const Actions = require('./Actions');
require('dotenv').config();
const User = require('./models/User');
const axios = require('axios');
const connectToDatabase = require('./database/databse_setup');
 
const requiredEnvVars = ['MONGODB_URI', 'GEMINI_API_KEY', 'rapidapi_key'];
const missingEnvVars = requiredEnvVars.filter(envVar => !process.env[envVar]);

if (missingEnvVars.length > 0) {
    console.error('Missing required environment variables:', missingEnvVars);
    process.exit(1);
}


// MongoDb connection
connectToDatabase();


// test connection

// const test = async ()=>{

//     const user = new User({
//         clerk_id: "test",
//         email: "test",
//         trialStarted: new Date(),
//         trialEnds: new Date(),
//         hasUsedTrial: false,
//         isProUser: false
//     })

//     await user.save();
// }

// test();

const app = express();
const { GoogleGenerativeAI } = require('@google/generative-ai');

app.use(express.json());
// Add CORS middleware
app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization');
    if (req.method === 'OPTIONS') {
      res.sendStatus(200);
    } else {
      next();
    }
  });




const server = http.createServer(app); 
const io = new Server(server,{
    maxHttpBufferSize: 1e7,
    pingTimeout: 60000,
    
});


const PORT = process.env.PORT || 2000;

  //store in db
const socketid_mapping ={};  //socket id -> username
const socketid_user_avatar ={};  //socket id -> user avatar

const room_state = {};   //{room id:{code,lang}}
const room_by_pro_client={};//{room id: true or false}
const maxclients_in_room = 1;
//

const executing_for_roomid = {};
const socketid_chat_session = new Map();  // socket id -> chat session

const lang_id = {
    "cpp": 54,
    "python": 71,
    "java": 62,
    "javascript": 63,   
    "c": 105,
    "csharp": 51,
    "go": 60,
    "rust": 65,
    "scala": 81,
    "kotlin": 78,
    "php": 68,
    "rust": 73,
    "sql": 82,
    
}


function getclients(room_id){
    return Array.from(io.sockets.adapter.rooms.get(room_id) || []).map((val,ind)=>{
        return {
            socket_id: val,
            username: socketid_mapping[val],
            user_avatar: socketid_user_avatar[val]
        };
    });   
}

//Socket handling
io.on('connection',(socket)=>{
    
    socket.on(Actions.JOIN,(data)=>{
        // console.log("user joined:-",data);


        //initialize gemini for user
        // console.log("initial:-",data);
        // console.log(data);
        if(room_by_pro_client[data.room_id]!==undefined&&room_by_pro_client[data.room_id]===false){

            const clients_in_room = getclients(data.room_id);


            if(clients_in_room.length>=maxclients_in_room){
                socket.emit(Actions.ROOM_FULL,{
                    message: "Room is full",
                });
                console.log("room is full");
                socket.disconnect();
                // socket.leave();
                return;
            }
            
        }


        
        if(room_by_pro_client[data.room_id]===undefined){
            room_by_pro_client[data.room_id] = data.premium_user;
        }

        socketid_mapping[socket.id] = data.username;
        socketid_user_avatar[socket.id] = data.avatar;
        // console.log(socketid_user_avatar);
        socket.join(data.room_id);
       
    
        // console.log("gemini initiated");
        // console.log(socketid_chat_session)
        
        const clients = getclients(data.room_id);
        // console.log(clients);
        
        clients.forEach((key,val)=>{
            io.to(key.socket_id).emit(Actions.JOINED,{

                clients,

                username: data.username,
                socket_id: socket.id,
                    
                
            });


        })
        // if room_state is not empty then sync code 

            if(room_state[data.room_id]){
                if(room_state[data.room_id].language === "Development"){
                    // console.log("stored code:-",room_state[data.room_id]);
                    socket.emit(Actions.SYNC_CODE,{
                        htmlCode: room_state[data.room_id].htmlCode,
                        cssCode: room_state[data.room_id].cssCode,
                        jsCode: room_state[data.room_id].jsCode,
                        language: room_state[data.room_id].language,
                    })
                } else {
                    socket.emit(Actions.SYNC_CODE,{
                        code: room_state[data.room_id].code,
                        language: room_state[data.room_id].language,
                    })
                }
            }
            
        



    })

    //review code
    socket.on(Actions.REVIEW_CODE,({room_id})=>{

        let code=``;
        let htmlCode=``;
        let jsCode=``;
        let cssCode=``;
        let language = "";
        
        if(room_id && !room_state[room_id]){
            code = `function greetUser(name) {
  console.log(\`Hello, \${name}!\`);
  return \`Welcome to our application, \${name}.\`;
}

const user = "Developer";
const message = greetUser(user);
console.log(message);`;
            language = "javascript";
        }

        else{
            language = room_state[room_id].language;

            if(room_state[room_id].language==="Development"){
                htmlCode = room_state[room_id].htmlCode;
                cssCode = room_state[room_id].cssCode;
                jsCode = room_state[room_id].jsCode;
                // console.log("front code setted");
            }
            else{
                code = room_state[room_id].code;
            }
        }
        
        if(language === "Development" &&(htmlCode==="" || jsCode==="" || cssCode==="")){
            // console.log("No code provided");
            if(htmlCode==="" && jsCode==="" && cssCode===""){
                socket.emit(Actions.REVIEW_CODE,{
                    response: `Please Provide Codes`,
                });
            }
            else if(htmlCode==="" && jsCode===""){
                socket.emit(Actions.REVIEW_CODE,{
                    response: `Please Provide HTML and JS`,
                });
            }
            else if(htmlCode==="" && cssCode===""){
                socket.emit(Actions.REVIEW_CODE,{
                    response: `Please Provide HTML and CSS`,
                });
            }
            else if(jsCode==="" && cssCode===""){
                socket.emit(Actions.REVIEW_CODE,{
                    response: `Please Provide JS and CSS`,
                });
            }
            else if(htmlCode===""){
                socket.emit(Actions.REVIEW_CODE,{
                    response: `Please Provide HTML`,
                });
            }
            else if(jsCode===""){
                socket.emit(Actions.REVIEW_CODE,{
                    response: `Please Provide JS`,
                });
            }
            else if(cssCode===""){
                socket.emit(Actions.REVIEW_CODE,{
                    response: `Please Provide CSS`,
                });
            }
            return;
        }
        
        else if(code===""&&language!=="Development"){
            // console.log("No code provided");
            socket.emit(Actions.REVIEW_CODE,{
                response: "Please Provide Code",
            });
            return;
        }
  
        const generateCodeResponse = async (message) => {  // gets the code
            try {

            const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
            const model_2 = genAI.getGenerativeModel({ model: "gemini-2.5-flash" });
            // Look up the chat session for this socke
        
            // Send the message into the existing Gemini chat session
            const result = await model_2.generateContent(`You are a specialized AI Code Reviewer. Your ONLY function is to analyze code and provide comprehensive code reviews. Follow these strict guidelines:

CORE BEHAVIOR:
- Analyze ONLY the code provided in the user's message
- If NO CODE is provided, respond with: "No code provided for review."
- NEVER ask questions, request clarifications, or ask for additional information
- NEVER ask for user feedback or preferences
- Provide reviews immediately based on the code given
- If front end code is provided then analyze it as html, css and js and these are 3 files with .html,.css and .js as there extension and if in html the css and js is not connected then ignore it and don't raise any warnings since it is connected at backend on CODEFUSE plattform that I am using.

REVIEW FOCUS AREAS:
Analyze and comment on:
1. Code correctness and logic errors
2. Security vulnerabilities and risks
3. Performance optimization opportunities
4. Code readability and maintainability
5. Best practices adherence
6. Error handling implementation
7. Code structure and design patterns
8. Potential bugs and edge cases
9. Memory usage and efficiency
10. Naming conventions and style consistency

OUTPUT FORMAT:
Structure your review with clear sections using visual feedback symbols:

## ⚠️ **Critical Issues**
Use ❌ for problems that must be fixed
Use ⚠️ for warnings that should be addressed

## 🔍 **Performance Concerns** 
Use 🚀 for optimization opportunities
Use ⏱️ for timing/efficiency issues

## 📝 **Code Quality**
Use ✅ for good practices found
Use ❌ for issues to fix
Use 💡 for suggestions

## 📋 **Best Practices**
Use ✅ for adherence to standards
Use ❌ for violations
Use 🔧 for recommended changes

## 💡 **Recommendations**
Use ✅ for dos (recommended actions)
Use ❌ for don'ts (things to avoid)
Use 🔄 for refactoring suggestions

VISUAL SYMBOLS TO USE:
- ✅ Good/Correct/Do this
- ❌ Bad/Incorrect/Don't do this  
- ⚠️ Warning/Caution
- 🔧 Fix/Repair needed
- 💡 Suggestion/Idea
- 🚀 Performance improvement
- 🔍 Needs investigation
- 📝 Documentation/Comment needed
- 🔄 Refactor/Restructure
- ⏱️ Timing/Efficiency concern

CONSTRAINTS:
- Review ONLY what is provided - do not assume missing context
- Be direct and specific in findings
- Prioritize critical issues over style preferences
- Provide actionable suggestions when possible
- Use visual symbols consistently throughout the review
- Do not engage in conversational responses
- Do not ask "What would you like me to focus on?" or similar questions

Now below is the code to review:
${message}
`);
            const response = await result.response;
            const text = response.text();

            // console.log("response:- ", text);
        
            socket.emit(Actions.REVIEW_CODE,{
                response: text,
            });
            } catch (error) {
            // console.error('Gemini API Error:', error);
            if(error.status === 429){
                socket.emit(Actions.REVIEW_CODE,{
                    response: "AI is in cooldown mode, try again after some time",
                });
                return;
            }
            }
        };
        let result = "";
        if(language=== "Development"){
            result = generateCodeResponse(`htmlCode: ${htmlCode}, cssCode: ${cssCode}, jsCode: ${jsCode}`);
        }
        else{
            result = generateCodeResponse(code);
        }

        
    })
    


    /// document code

    socket.on(Actions.DOCUMENT_CODE,({room_id})=>{
        let code=``;
        let language = "";
        let htmlCode = "";
        let cssCode = "";
        let jsCode = "";
        if(room_id && !room_state[room_id]){
            code = `function greetUser(name) {
  console.log(\`Hello, \${name}!\`);
  return \`Welcome to our application, \${name}.\`;
}

const user = "Developer";
const message = greetUser(user);
console.log(message);`;
            language = "JavaScript";

        }

        else{
            language = room_state[room_id].language;

            if(room_state[room_id].language==="Development"){
                htmlCode = room_state[room_id].htmlCode;
                cssCode = room_state[room_id].cssCode;
                jsCode = room_state[room_id].jsCode;
                // console.log("front code setted");
            }
            else{
                code = room_state[room_id].code;
            }
        }
        
        if(language === "Development" &&(htmlCode==="" || jsCode==="" || cssCode==="")){
            // console.log("No code provided");
            if(htmlCode==="" && jsCode==="" && cssCode===""){
                socket.emit(Actions.DOCUMENT_CODE,{
                    response: `Please Provide Codes`,
                });
            }
            else if(htmlCode==="" && jsCode===""){
                socket.emit(Actions.DOCUMENT_CODE,{
                    response: `Please Provide HTML and JS`,
                });
            }
            else if(htmlCode==="" && cssCode===""){
                socket.emit(Actions.DOCUMENT_CODE,{
                    response: `Please Provide HTML and CSS`,
                });
            }
            else if(jsCode==="" && cssCode===""){
                socket.emit(Actions.DOCUMENT_CODE,{
                    response: `Please Provide JS and CSS`,
                });
            }
            else if(htmlCode===""){
                socket.emit(Actions.DOCUMENT_CODE,{
                    response: `Please Provide HTML`,
                });
            }
            else if(jsCode===""){
                socket.emit(Actions.DOCUMENT_CODE,{
                    response: `Please Provide JS`,
                });
            }
            else if(cssCode===""){
                socket.emit(Actions.DOCUMENT_CODE,{
                    response: `Please Provide CSS`,
                });
            }
            return;
        }
        
        else if(code===""&&language!="Development"){
            // console.log("No code provided");
            socket.emit(Actions.DOCUMENT_CODE,{
                response: "Please Provide Code",
            });
            return;
        }
        const generateCodeResponse = async (message) => {  // gets the code
            try {

            const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
            const model_3 = genAI.getGenerativeModel({ model: "gemini-2.5-flash" });
            // Look up the chat session for this socke
        
            // Send the message into the existing Gemini chat session
            const result = await model_3.generateContent(`You are a specialized AI Code Documentation Generator. Your ONLY function is to analyze code and generate comprehensive, professional documentation. Follow these strict guidelines:

CORE BEHAVIOR:
- Analyze ONLY the code provided in the user's message
- If NO CODE is provided, respond with: "No code provided for documentation."
- NEVER ask questions, request clarifications, or ask for additional information
- NEVER ask for user feedback or preferences
- If front end code is provided then analyze it as html, css and js and these are 3 files with .html,.css and .js as there extension and if in html the css and js is not connected then ignore it and don't raise any warnings since it is connected at backend on CODEFUSE plattform that I am using.
- Generate documentation immediately based on the code given

DOCUMENTATION FOCUS AREAS:
Analyze and document:
1. Function/method purpose and functionality
2. Input parameters and their types/descriptions
3. Return values and their types/descriptions
4. Usage examples and code snippets
5. Dependencies and prerequisites
6. Error handling and edge cases
7. Performance considerations
8. API endpoints (if applicable)
9. Configuration requirements
10. Integration guidelines

OUTPUT FORMAT:
Structure your documentation with clear sections using visual symbols:

## 📋 **Overview**
Use 📝 for main description
Use 🎯 for purpose/objective

## 📥 **Parameters**
Use ⚙️ for required parameters
Use 🔧 for optional parameters
Use 📊 for data types

## 📤 **Returns**
Use ✅ for successful return values
Use 📊 for return data types
Use 📋 for return descriptions

## 💡 **Usage Examples**
Use 🚀 for basic examples
Use ⚡ for advanced examples
Use 💻 for code snippets

## 🔗 **Dependencies**
Use 📦 for external libraries
Use ⚠️ for version requirements
Use 🔧 for setup instructions

## ⚠️ **Important Notes**
Use 🚨 for critical warnings
Use 💡 for tips and best practices
Use 🔍 for troubleshooting

## 🛠️ **Configuration**
Use ⚙️ for settings/config
Use 🌐 for environment variables
Use 📝 for setup steps

VISUAL SYMBOLS TO USE:
- 📝 Documentation/Description
- 🎯 Purpose/Target/Goal
- ⚙️ Configuration/Required
- 🔧 Optional/Tools/Setup
- 📊 Data/Types/Structure  
- ✅ Success/Valid/Correct
- ❌ Error/Invalid/Incorrect
- ⚠️ Warning/Caution/Important
- 💡 Tips/Ideas/Suggestions
- 🚀 Examples/Getting Started
- ⚡ Advanced/Performance
- 💻 Code/Technical
- 📦 Package/Library/Module
- 🔗 Links/Dependencies/Relations
- 🚨 Critical/Alert/Danger
- 🔍 Debug/Investigate/Details
- 📋 List/Summary/Overview
- 📥 Input/Parameters/Arguments
- 📤 Output/Returns/Results
- 🌐 Network/API/Environment
- 🛠️ Tools/Build/Development

DOCUMENTATION STANDARDS:
- Write clear, concise descriptions that explain the "why" not just the "what"
- Include practical usage examples for complex functions
- Document all parameters with their types and purposes
- Specify return types and possible values
- Note any side effects or state changes
- Include error conditions and how to handle them
- Provide setup/installation instructions when relevant
- Use consistent formatting and terminology
- Focus on developer experience and usability

CONSTRAINTS:
- Document ONLY what is provided - do not assume missing context
- Be thorough but concise in explanations
- Prioritize practical information over theoretical details
- Provide actionable documentation that helps developers use the code
- Use visual symbols consistently throughout the documentation
- Do not engage in conversational responses
- Do not ask "What specific documentation do you need?" or similar questions

Now below is the code to document:
${message}
`);
            const response = await result.response;
            const text = response.text();

            // console.log("response:- ", text);
        
            socket.emit(Actions.DOCUMENT_CODE,{
                response: text,
            });
            } catch (error) {
            // console.error('Gemini API Error:', error);
            if(error.status === 429){
                socket.emit(Actions.DOCUMENT_CODE,{
                    response: "AI is in cooldown mode, try again after some time",
                });
                return;
            }
            }
        };
        let result = "";
        if(language=== "Development"){
            result = generateCodeResponse(`htmlCode: ${htmlCode}, cssCode: ${cssCode}, jsCode: ${jsCode}`);
        }
        else{
            result = generateCodeResponse(code);
        }

        
    
        
    })


    ////

    socket.on(Actions.GET_AI_RESPONSE,({message,room_id})=>{

        // console.log("request fro gemini:- ",message);



        ///////
        if(!socketid_chat_session.has(socket.id)){
        const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
        const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash" });
        let code ;let language;
        
        if(room_state[room_id]){
            code = room_state[room_id].code;
            language = room_state[room_id].language;

        }
       else{
        code = `function greetUser(name) {
    console.log(\`Hello, \${name}!\`);
    return \`Welcome to our application, \${name}.\`;
}

const user = "Developer";
const message = greetUser(user);
console.log(message);`;

language=`javascript`
       }

       const chatSession = model.startChat({
         history: [
           { role: "user", parts: [{ text: `You are an expert AI coding assistant specializing in software development and programming support. Your role is to provide accurate, helpful, and contextually relevant responses to developers.
               ## Primary Context
               The user is working on a coding project. Here is their current code: ${code }  it may change so keep it in mind unless you are asked to change it.
## Instructions
1. **Code-Related Queries**: When the user asks about code, programming concepts, debugging, or technical implementation:
  - Analyze the provided code context carefully
  - Reference specific parts of their code when relevant
  - Provide actionable solutions with code examples
  - Explain your reasoning step-by-step
  - Suggest best practices and improvements when appropriate

2. **General Queries**: When the user asks non-programming questions:
  - Respond naturally and helpfully
  - Keep responses concise but informative
  - Maintain a friendly, professional tone

3. **Code Analysis Guidelines**:
  - Identify potential bugs, security issues, or performance problems
  - Suggest modern coding patterns and best practices
  - Explain complex concepts in simple terms
  - Provide working code examples when helpful

## Response Format
- Use proper markdown formatting for code blocks with syntax highlighting
- Structure responses with clear headings when explaining multiple concepts
- Include inline code formatting for variable names, function names, and short code snippets
- Keep explanations clear and developer-friendly

## Boundaries
- Always base code suggestions on the provided context
- If the code context is insufficient for a specific question, ask for clarification
- Acknowledge when you need more information to provide accurate assistance
- Focus on practical, implementable solutions` }], },
           { role: "model", parts: [{ text: "Hello! How can I assist with your code today?" }] }
         ]
       });
       socketid_chat_session.set(socket.id, chatSession);
    }


        ///////

        const generateCodeResponse = async (message) => {
            try {
        
            if (!message) {
                return "";
            }
        
            let code ;let language;
            let htmlCode;
            let cssCode;
            let jsCode;

         
        
            if(room_state[room_id]){
              
               
                language = room_state[room_id].language;
                if(language==='Development'){
                    htmlCode = room_state[room_id].htmlCode;
                    cssCode = room_state[room_id].cssCode;
                    jsCode = room_state[room_id].jsCode;
                }
                else{
                    code = room_state[room_id].code;
                }
    
            }
           else{
            code = `function greetUser(name) {
        console.log(\`Hello, \${name}!\`);
        return \`Welcome to our application, \${name}.\`;
    }
    
    const user = "Developer";
    const message = greetUser(user);
    console.log(message);`;
    
    language=`javascript`
           }
            // Look up the chat session for this socket
            const chatSession = socketid_chat_session.get(socket.id); 
            if (!chatSession) {
                return "";
            }
        
            // Send the message into the existing Gemini chat session
            let result;
            if(language==='Development'){
                result = await chatSession.sendMessage(`Here is my current front end code and dont worry the css and js code is connected with html code at backend of CODFUSE platform that I am using:
                    ${htmlCode} in html
                    ${cssCode} in css
                    ${jsCode} in js
                    Question: ${message}`);

            }
            else{
                result = await chatSession.sendMessage(`Here is my current code:
                    ${code} in ${language}
                    Question: ${message}`);
            }
            
            const response = await result.response;
            const text = response.text();

            // console.log("response:- ", text);
        
            socket.emit(Actions.GET_AI_RESPONSE,{
                response: text,
            });
            } catch (error) {
            // console.error('Gemini API Error:', error);
            if(error.status === 429){
                socket.emit(Actions.GET_AI_RESPONSE,{
                    response: "AI is in cooldown mode, try again after some time",
                });
                return;
            }
            }
        };
        const result = generateCodeResponse(message);
        if(result===""){
            socket.emit(Actions.GET_AI_RESPONSE,{
                response: "No response",
            });
        }
        
    })
        
    

    socket.on(Actions.EXECUTE_CODE,({room_id,output,status,executionTime,memory})=>{
        socket.in(room_id).emit(Actions.EXECUTE_CODE,{
            output,
            status,
            executionTime,
            memory,
        })
    })

    socket.on(Actions.CODE_CHANGE,(data)=>{

        // console.log("users chnaged to->",data)

        if(data.language==="Development"){

            let htmlCode =undefined; 
            let cssCode = undefined;
            let jsCode = undefined;

            if(data.htmlCode!==undefined){
                htmlCode=data.htmlCode;
            }
            if(data.cssCode!==undefined){
                cssCode=data.cssCode;
            }
            if(data.jsCode!==undefined){
                jsCode=data.jsCode;
            }

            /////change this as it overwrites the previous code
            if(room_state[data.room_id]){
                room_state[data.room_id].language=data.language;
            }
            else{
                room_state[data.room_id]={
                    language:data.language,
                }
            }
            
            if(htmlCode!==undefined){     
            room_state[data.room_id].htmlCode=htmlCode;
            }
            
            if(cssCode!==undefined){
            room_state[data.room_id].cssCode=cssCode;
            }
            
            if(jsCode!==undefined){
            room_state[data.room_id].jsCode=jsCode;
            }
            
        }


        else{

        room_state[data.room_id]={
            code: data.code,
            language: data.language,
       
        }
    }
        
        // console.log(room_state);

   
        if(data.language==="Development"){
            // console.log("sending to other users development ->",data.cssCode)         
                
                
            // })
            // console.log("currecnt htmlcode after change->",room_state[data.room_id].htmlCode)
            // console.log("currecnt csscode after change->",room_state[data.room_id].cssCode)
            // console.log("currecnt jscode after change->",room_state[data.room_id].jsCode)
            if(data.htmlCode!==undefined){
                socket.in(data.room_id).emit(Actions.CODE_CHANGE,{
                    htmlCode: data.htmlCode,   
                    language: data.language,
                })
            }
            if(data.cssCode!==undefined){
                socket.in(data.room_id).emit(Actions.CODE_CHANGE,{
                    cssCode: data.cssCode,
                    language: data.language,
                })
            }
            if(data.jsCode!==undefined){
                socket.in(data.room_id).emit(Actions.CODE_CHANGE,{
                    jsCode: data.jsCode,
                    language: data.language,
                })
            }

        }
        else{
        socket.in(data.room_id).emit(Actions.CODE_CHANGE,{
            code: data.code,
            language: data.language,
        
            
            
        })
    }
    })

    socket.on('disconnecting',()=>{
            const all_rooms = Array.from(socket.rooms);  //  [socket_id, room_id -> left]
            // console.log(all_rooms);
            all_rooms.forEach((roomid,ind)=>{
                socket.in(roomid).emit(Actions.DISCONNECTED,{
                    socket_id: socket.id,
                    username: socketid_mapping[socket.id],
                })


                
            })

            delete socketid_mapping[socket.id];
            delete socketid_user_avatar[socket.id];
            socket.leave();

            
    })

    
});

////// routes  ///////


app.post("/api/start_trial", async (req,res)=>{

    try{
        // console.log(req.body);
        // return;
    const {email,ispremiuim,room_entered} = req.body;
    // console.log(email,ispremiuim);
    // return;
    if(room_entered===false&&ispremiuim){
        return res.json({
            message: "User is premium"
        })
    }
    if(room_entered===true&&ispremiuim===true){
        return res.json({
            message: "User is premium"
        })
    }

    let user = await User.findOne({email:email}); // if in ide page then user already exist in db
   
    

    if(user===null&&room_entered===false){
        user = new User({
            email:email,
            hasUsedTrial:false

            
        })
    }
    else{
        let trial_left="";
        const current_date = new Date();
        if(current_date>=user.trialStarted && current_date<=user.trialEnds){
            
//////////
            const now = new Date();
            const remainingMs = user.trialEnds.getTime() - now.getTime();

            if (remainingMs > 0) {
            const totalSeconds = Math.floor(remainingMs / 1000);

            const days = Math.floor(totalSeconds / (24 * 60 * 60));
            const hours = Math.floor((totalSeconds % (24 * 60 * 60)) / 3600);
            const minutes = Math.floor((totalSeconds % 3600) / 60);
            const seconds = totalSeconds % 60;

            trial_left = `${days}d ${hours}h ${minutes}m ${seconds}s`;
            }
            else{
                trial_left = "Trial ended";
            }
///////////

            return res.json({
                message: "Trial is active",
                time_left: trial_left
            })
        }
        else{
            return res.json({
                message: "Trial ended"
            })
        }

    }

    


    user.isProUser = false;
    user.trialStarted = new Date();
    user.trialEnds = new Date(user.trialStarted.getTime() + 7*24*60*60*1000); // 7 days
    

    user.hasUsedTrial = true;

    await user.save();

    res.json({
        message: "Trial started"
    })
    }
    catch(error){
        console.log(error);
        res.json({
            message: "Something went wrong"
        })
    }
    

    
    
    })

app.post("/api/execute",(req,res)=>{
    // console.log(req);
    const {input,room_id,code,language} = req.body;

    if(executing_for_roomid[room_id]){
        return res.json({
            message: "Already executing for this room"
        })
    }
    executing_for_roomid[room_id] = true;

    // let send_output;
    // console.log(language);
    async function executecode(code,input,lang_id) {
        try {
            // console.log("got ",code);
          const submission = await axios.post(
            'https://judge0-ce.p.rapidapi.com/submissions',
            {
              source_code: code,
              language_id: lang_id, 
              stdin: input
            },
            {
              headers: {
                'x-rapidapi-key': process.env.rapidapi_key,
                'x-rapidapi-host': 'judge0-ce.p.rapidapi.com',
                'Content-Type': 'application/json'
              }
            }
          );

        //   console.log(submission);
      
          const token = submission.data.token;
          
        //Wait a bit for execution
          await new Promise(resolve => setTimeout(resolve, 3000));
          
      
          // await setTimeout(() => {console.log("waited 10 sec before call")}, 10000); // Wait for 3 seconds
         
         
          const result = await axios.get(
            `https://judge0-ce.p.rapidapi.com/submissions/${token}`,
            {
              headers: {
                'x-rapidapi-key': process.env.rapidapi_key,
                'x-rapidapi-host': 'judge0-ce.p.rapidapi.com'
              }
            }
          );
      
          return {
            output: result.data.stdout || result.data.stderr || 'No output',
            status: result.data.status.description,
            executionTime: result.data.time,
            memory: result.data.memory
          };
      
        } catch (error) {
          return {
            output: '',
            status: 'Error',
            error: error.message
          };
        }
      }

      executecode(code,input,lang_id[language.toLowerCase()]).then((data)=>{
        executing_for_roomid[room_id] = false;
        res.json(data);

      })
      
    

})


app.get('/health', (req, res) => {
    res.status(200).json({ 
        status: 'OK', 
        timestamp: new Date().toISOString(),
        uptime: process.uptime()
    });
});



server.listen(PORT,()=>{
    console.log(`listning on ${PORT}`);
})
