const mongoose = require("mongoose");


const userschema = new mongoose.Schema({
    email:{
        type:String,
        required:true,
        unique:true
    },
    //trial related fields
    trialStarted: {
        type: Date,
        default: null
      },
      trialEnds: {
        type: Date,
        default: null
      },
      hasUsedTrial: {
        type: Boolean,
        default: false
      },
      isProUser: {
        type: Boolean,
        default: false
      }
    
},{timestamps:true}) 

// method/funton on each document 
userschema.methods.isTrialActive = ()=>{

    if(!this.trialStarted || !this.trialEnds){
        return false;
    }
    return true;
}

userschema.methods.canStartTrial = ()=>{

    if(this.hasUsedTrial){
        return false;
    }
    
    return true;
}


module.exports = mongoose.model("User", userschema);

